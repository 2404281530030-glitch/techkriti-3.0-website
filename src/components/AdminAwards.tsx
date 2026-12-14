import { useEffect, useState } from "react";
import { toast } from "sonner";
import { adminClient as supabase } from "@/lib/admin-client";
import { events3 } from "@/data/events3";
import type { Tables } from "@/integrations/supabase/types";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

type Award = Tables<"event_awards">;
const blank = { rank: "1", reward: "", cash: "0", exception: false };
export function AdminAwards() {
  const [slug, setSlug] = useState(events3[0]?.slug ?? "");
  const [visible, setVisible] = useState<Award[]>([]);
  const [form, setForm] = useState(blank);
  const [busy, setBusy] = useState(false);
  const [version, setVersion] = useState(0);
  const isFlagship = events3.some((event) => event.slug === slug && event.flagship);
  useEffect(() => {
    let active = true;
    setVisible([]);
    setForm(blank);
    void supabase.from("event_awards").select("*").eq("event_slug", slug).order("rank")
      .then(({ data, error }) => {
        if (!active) return;
        if (error) toast.error("Could not load event awards.");
        else setVisible(data ?? []);
      });
    return () => { active = false; };
  }, [slug, version]);

  async function save() {
    const rank = Number(form.rank);
    const cash = Number(form.cash);
    const reward = form.reward.trim();
    if (!Number.isSafeInteger(rank) || rank < 1 || rank > 20 ||
      !Number.isSafeInteger(cash) || cash < 0 || cash > 10000000 || reward.length > 240 ||
      (!reward && cash === 0) || (!isFlagship && cash > 0 && !form.exception)) {
      toast.error("Enter a rank, a reward, and a valid whole-rupee amount. Cash outside flagship events needs explicit approval.");
      return;
    }
    setBusy(true);
    const { error } = await supabase.from("event_awards").upsert({
      event_slug: slug, rank, award_details: reward, cash_inr: cash,
      cash_exception: !isFlagship && cash > 0 && form.exception,
      published_at: null, updated_at: new Date().toISOString(),
    }, { onConflict: "event_slug,rank" });
    setBusy(false);
    if (error) { toast.error(error.message); return; }
    toast.success("Private award draft saved.");
    setVersion((value) => value + 1);
  }

  async function publish(published: boolean, id?: string) {
    setBusy(true);
    const now = new Date().toISOString();
    let query = supabase.from("event_awards").update({ published_at: published ? now : null, updated_at: now }).eq("event_slug", slug);
    if (id) query = query.eq("id", id);
    const { error } = await query;
    setBusy(false);
    if (error) { toast.error(error.message); return; }
    toast.success(published ? "Awards published." : "Awards removed from public view.");
    setVersion((value) => value + 1);
  }

  return <section className="max-w-3xl space-y-5">
    <h2 className="font-display text-xl font-bold">Prizes and awards</h2>
    <div className="space-y-2">
      <Label htmlFor="award-event">Event</Label>
      <select className="block w-full rounded-md border border-border bg-background p-2" id="award-event"
        value={slug} disabled={busy} onChange={(event) => setSlug(event.target.value)}>
        {events3.map((event) => <option key={event.slug} value={event.slug}>{event.title}</option>)}
      </select>
    </div>
    <form className="space-y-3 rounded-lg border border-border p-4" onSubmit={(event) => { event.preventDefault(); void save(); }}>
      <p className="text-sm text-muted-foreground">Saving a rank keeps it private until published again.</p>
      <div className="grid gap-3 sm:grid-cols-2">
        <div><Label htmlFor="award-rank">Rank</Label><Input id="award-rank" type="number" min={1} max={20} value={form.rank}
          onChange={(event) => setForm({ ...form, rank: event.target.value })} /></div>
        <div><Label htmlFor="award-cash">Cash award (₹)</Label><Input id="award-cash" type="number" min={0} step={1} value={form.cash}
          onChange={(event) => setForm({ ...form, cash: event.target.value })} /></div>
      </div>
      <div><Label htmlFor="award-reward">Trophy, medal, certificate or other award</Label>
        <Input id="award-reward" value={form.reward} maxLength={240} onChange={(event) => setForm({ ...form, reward: event.target.value })} /></div>
      {!isFlagship && Number(form.cash) > 0 && <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" checked={form.exception} onChange={(event) => setForm({ ...form, exception: event.target.checked })} />
        Approve cash as an exception for this non-flagship event
      </label>}
      <Button type="submit" disabled={busy}>Save private draft</Button>
    </form>
    {visible.length > 0 && <div className="flex flex-wrap gap-2">
      <Button variant="outline" disabled={busy} onClick={() => publish(true)}>Publish all ranks for this event</Button>
      <Button variant="outline" disabled={busy} onClick={() => publish(false)}>Hide all ranks</Button>
    </div>}
    <ul className="space-y-2">{visible.map((award) => <li className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-border p-3" key={award.id}>
      <p><strong>Rank {award.rank}</strong> · {award.award_details || "Cash award"}{award.cash_inr > 0 && ` · ₹${award.cash_inr}`}
        <span className="ml-2 text-xs text-muted-foreground">{award.published_at ? "Published" : "Draft"}</span></p>
      <div className="flex gap-2">
        <Button size="sm" variant="ghost" disabled={busy} onClick={() => setForm({ rank: String(award.rank), reward: award.award_details, cash: String(award.cash_inr), exception: award.cash_exception })}>Edit</Button>
        <Button size="sm" variant="outline" disabled={busy} onClick={() => publish(!award.published_at, award.id)}>
          {award.published_at ? "Hide" : "Publish"}
        </Button>
      </div>
    </li>)}</ul>
  </section>;
}
