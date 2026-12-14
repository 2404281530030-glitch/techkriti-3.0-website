import { useEffect, useState } from "react";
import { adminClient as supabase } from "@/lib/admin-client";
import { events3 } from "@/data/events3";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

const empty = { capacity: "", enabled: false, opens: "", closes: "" };
function asIst(value: string | null) {
  return value ? new Date(Date.parse(value) + 330 * 60000).toISOString().slice(0, 16) : "";
}
export function AdminEventCapacity() {
  const [slug, setSlug] = useState(events3[0]?.slug ?? "");
  const [form, setForm] = useState(empty);
  const [status, setStatus] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let active = true;
    setBusy(true);
    setStatus("");
    setForm(empty);
    void supabase.from("event_booking_rules").select("*").eq("event_slug",slug).maybeSingle().then(({data,error}) => {
      if (!active) return;
      if (data) setForm({capacity:String(data.capacity),enabled:data.enabled,opens:asIst(data.open_at),closes:asIst(data.close_at)});
      if (error) setStatus("Could not load this event’s capacity rules.");
      setBusy(false);
    });
    return () => { active = false; };
  }, [slug]);
  async function save() {
    const capacity = Number(form.capacity);
    const openAt = form.opens ? form.opens + ":00+05:30" : null;
    const closeAt = form.closes ? form.closes + ":00+05:30" : null;
    if (!Number.isSafeInteger(capacity) || capacity < 1 || capacity > 100000 ||
      (openAt && closeAt && Date.parse(openAt) >= Date.parse(closeAt))) {
      setStatus("Enter a positive capacity and a closing time later than the opening time.");
      return;
    }
    setBusy(true);
    try {
      const { error } = await supabase.from("event_booking_rules").upsert({
        event_slug:slug, capacity, enabled:form.enabled, open_at:openAt, close_at:closeAt, updated_at:new Date().toISOString(),
      });
      setStatus(error ? error.message : "Event rules saved. Existing registrations are unchanged.");
    } finally { setBusy(false); }
  }
  return <form className="max-w-xl space-y-4" onSubmit={(event) => { event.preventDefault(); void save(); }}>
    <h2 className="font-display text-xl font-bold">Event capacity and booking windows</h2>
    <p className="text-sm text-muted-foreground">Events are closed until expressly opened. Use confirmed numbers only; changing capacity does not cancel existing bookings.</p>
    <Label htmlFor="capacity-event">Event</Label>
    <select id="capacity-event" className="block w-full rounded border bg-background p-2" value={slug} onChange={(event) => setSlug(event.target.value)}>
      {events3.map((event) => <option value={event.slug} key={event.slug}>{event.title}</option>)}
    </select>
    <Label htmlFor="capacity-count">Maximum participants</Label>
    <Input id="capacity-count" value={form.capacity} type="number" min={1} max={100000} required onChange={(event) => setForm({ ...form, capacity:event.target.value })} />
    <Label htmlFor="capacity-opens">Opens (IST, optional)</Label>
    <Input id="capacity-opens" value={form.opens} type="datetime-local" onChange={(event) => setForm({...form, opens:event.target.value})} />
    <Label htmlFor="capacity-closes">Closes (IST, optional)</Label>
    <Input id="capacity-closes" value={form.closes} type="datetime-local" onChange={(event) => setForm({...form, closes:event.target.value})} />
    <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={form.enabled}
      onChange={(event) => setForm({ ...form, enabled:event.target.checked })} /> Allow new entries for this event</label>
    <Button disabled={busy} type="submit">Save booking rules</Button>
    <p role="status" className="text-sm">{status}</p>
  </form>;
}
