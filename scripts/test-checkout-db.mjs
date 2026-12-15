import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';

const { PGlite } = await import(process.env.PGLITE_TEST_ENTRY
  ? pathToFileURL(process.env.PGLITE_TEST_ENTRY).href
  : '@electric-sql/pglite');
const db = new PGlite();
try {
  await db.exec(`
    CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
    CREATE SCHEMA auth;
    CREATE TABLE auth.users(id uuid PRIMARY KEY, email text, raw_user_meta_data jsonb DEFAULT '{}', email_confirmed_at timestamptz);
    CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$
      SELECT nullif(current_setting('request.jwt.claim.sub', true), '')::uuid
    $$;
    GRANT USAGE ON SCHEMA auth TO anon, authenticated, service_role;
  `);
  const migrations = new URL('../drizzle/migrations/', import.meta.url);
  for (const f of (await readdir(migrations)).filter(f => f.endsWith('.sql')).sort()) {
    await db.exec(await readFile(new URL(f, migrations), 'utf8'));
  }
  async function roleAs(role, run) {
    await db.exec('SET ROLE ' + role);
    try { return await run(); }
    finally { await db.exec('RESET ROLE'); }
  }
  const fixture = async n => {
    const id = '11000000-0000-0000-0000-00000000000' + n;
    await db.query("INSERT INTO auth.users(id,email,raw_user_meta_data) VALUES ($1,$2,'{\"name\":\"Fixture\"}')", [id, 'fixture'+n+'@example.invalid']);
    await db.query("UPDATE participants SET phone='0000000000',college='Fixture college' WHERE user_id=$1", [id]);
    return id;
  };
  const [alice, bob, carol, dave] = await Promise.all([1,2,3,4].map(fixture));
  await db.exec("INSERT INTO event_booking_rules(event_slug,capacity,enabled,general_checkout_enabled) VALUES ('binding-a',1,true,true),('binding-b',1,true,true),('binding-c',1,true,true),('binding-d',1,true,true),('binding-e',1,true,true),('binding-team',1,true,false)");
  const result = async (sql, args) => (await db.query(sql, args)).rows[0].result;
  const begin = (who, ...events) => result('SELECT begin_general_checkout($1,$2) AS result', [who,events]);
  const bind = (who, id, order, amount) => result('SELECT bind_general_checkout_order($1,$2,$3,$4) AS result', [who,id,order,amount]);
  const confirm = (order, payment, amount) => result('SELECT finalize_general_checkout_capture($1,$2,$3) AS result', [order,payment,amount]);
  const expire = async (id, who) => {
    const old = '2000-01-01T00:00:00Z';
    await db.query('UPDATE checkout_attempts SET expires_at=$1 WHERE id=$2',[old,id]);
    await db.query('UPDATE checkout_seat_holds SET expires_at=$1 WHERE participant_id=$2',[old,who]);
  };
  await roleAs('authenticated', async () => {
    await assert.rejects(begin(alice, 'binding-a'), /permission denied/i);
    await assert.rejects(bind(alice, alice, 'order_Forged',14900), /permission denied/i);
    await assert.rejects(confirm('order_Forged', 'pay_Forged',14900), /permission denied/i);
    await assert.rejects(db.query('SELECT * FROM checkout_captures'), /permission denied/i);
  });
  const a = await roleAs('service_role', async () => {
    await assert.rejects(begin(alice,'binding-team'), /not available for general-pass/i);
    const attempt = await begin(alice, 'binding-b', 'binding-a');
    assert.deepEqual(attempt.events, ['binding-a','binding-b']);
    assert.equal(attempt.amountPaise, 14900);
    await assert.rejects(begin(bob, 'binding-a'), /are full/i);
    await assert.rejects(begin(alice, 'binding-a'), /existing reservation/i);
    await assert.rejects(bind(alice, attempt.attemptId,'order_WrongQuote',14800), /does not match/i);
    await assert.rejects(bind(bob, attempt.attemptId,'order_WrongOwner',14900), /does not match/i);
    assert.equal(await bind(alice,attempt.attemptId,'order_Main',14900), 'order_Main');
    assert.equal(await bind(alice,attempt.attemptId,'order_OtherTab',14900), 'order_Main');
    return attempt;
  });
  await db.exec('UPDATE settings SET fee_amount=199');
  await roleAs('service_role', async () => {
    assert.equal((await begin(alice, 'binding-a','binding-b')).attemptId,a.attemptId);
    assert.equal((await begin(alice, 'binding-a','binding-b')).amountPaise,14900);
    assert.equal(await confirm('order_OtherTab','pay_Unbound',14900), 'unknown_order');
    assert.equal(await confirm('order_Main','pay_Main',14900), 'confirmed');
    assert.equal(await confirm('order_Main','pay_Main',14900), 'confirmed');
    assert.equal(await confirm('order_Main','pay_Second',14900), 'needs_review');
  });
  assert.deepEqual((await db.query("SELECT payment_status, amount_paid FROM participants WHERE user_id=$1",[alice])).rows,
    [{payment_status:'paid',amount_paid:149}]);
  assert.equal((await db.query('SELECT count(*)::int AS n FROM event_registrations WHERE user_id=$1',[alice])).rows[0].n,2);
  assert.equal((await db.query('SELECT count(*)::int AS n FROM checkout_seat_holds WHERE participant_id=$1',[alice])).rows[0].n,0);
  const old = await roleAs('service_role', async () => {
    const attempt = await begin(bob,'binding-c');
    await bind(bob,attempt.attemptId,'order_Expired',19900);
    return attempt;
  });
  await expire(old.attemptId,bob);
  await roleAs('service_role', async () => {
    const next = await begin(bob,'binding-d');
    await bind(bob,next.attemptId,'order_New',19900);
    const competitor = await begin(carol,'binding-c');
    await bind(carol,competitor.attemptId,'order_Competitor',19900);
    assert.equal(await confirm('order_Expired','pay_Late',19900),'needs_review');
    assert.equal(await confirm('order_Expired','pay_Late',19900),'needs_review');
    assert.equal(await confirm('order_Competitor','pay_Competitor',19900),'confirmed');
    assert.equal(await confirm('order_New','pay_New',19900),'needs_review');
    await assert.rejects(begin(bob,'binding-d'), /resolved/i);
    await assert.rejects(begin(dave,'binding-d'), /are full/i);
    const another = await begin(dave,'binding-e');
    await bind(dave,another.attemptId,'order_Amount',19900);
    assert.equal(await confirm('order_Amount','pay_WrongAmount',15000),'needs_review');
  });
  assert.deepEqual((await db.query("SELECT event_slug FROM event_registrations WHERE user_id=$1",[carol])).rows,[{event_slug:'binding-c'}]);
  assert.deepEqual((await db.query("SELECT event_slug FROM checkout_seat_holds WHERE participant_id=$1",[bob])).rows,[{event_slug:'binding-d'}]);
  assert.equal((await db.query('SELECT count(*)::int AS n FROM event_registrations WHERE user_id=$1',[bob])).rows[0].n,0);
  assert.deepEqual((await db.query("SELECT detail FROM checkout_captures WHERE payment_id='pay_Late'")).rows,[{detail:'expired_hold'}]);
  assert.deepEqual((await db.query("SELECT detail FROM checkout_captures WHERE payment_id='pay_WrongAmount'")).rows,[{detail:'amount_mismatch'}]);
  assert.equal((await db.query('SELECT count(*)::int AS n FROM event_registrations WHERE user_id=$1',[dave])).rows[0].n,0);
  console.log('Checkout DB checks passed: service authorization, ordered seat holds, saved quotes, order reuse, amount, capacity, duplicates and safe late capture.');
} finally {
  await db.close();
}
