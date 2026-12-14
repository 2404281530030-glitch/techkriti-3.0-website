import { useState } from "react";
import { adminClient as supabase } from "@/lib/admin-client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

export function AdminStaffAccess() {
  const [person, setPerson] = useState("");
  const [role, setRole] = useState("gate");
  const [academic, setAcademic] = useState("");
  const [participant, setParticipant] = useState("");
  const [title, setTitle] = useState("");
  const [opens, setOpens] = useState("");
  const [closes, setCloses] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  async function save(run: () => PromiseLike<{ error: { message: string } | null }>, success: string) {
    setBusy(true);
    setMessage("");
    try {
      const { error } = await run();
      setMessage(error ? error.message : success);
    } catch {
      setMessage("The update could not be saved. Try again.");
    } finally { setBusy(false); }
  }
  return <section className="max-w-2xl space-y-6">
    <h2 className="font-display text-xl font-bold">Staff access and attendance</h2>
    <p className="text-sm text-muted-foreground">People must sign up first. Use their participant ID rather than their email or phone.</p>
    <div className="space-y-3 rounded-lg border p-4">
      <h3 className="font-semibold">Portal access</h3>
      <Label htmlFor="staff-id">Staff participant ID</Label>
      <Input id="staff-id" value={person} placeholder="TK3-…" onChange={(event) => setPerson(event.target.value)} />
      <Label htmlFor="staff-role">Portal role</Label>
      <select id="staff-role" className="block rounded border bg-background p-2" value={role} onChange={(event) => setRole(event.target.value)}>
        <option value="gate">Gate staff</option><option value="academic">Academic reviewer</option><option value="coordinator">Coordinator</option>
      </select>
      <div className="flex gap-2">{[true,false].map((allow) => <Button key={String(allow)} variant={allow ? "default" : "outline"}
        disabled={busy || !person.trim()} onClick={() => void save(() => supabase.rpc("set_staff_access", { person_code: person, role_name: role, allow_access: allow }), allow ? "Staff access granted." : "Staff access revoked.")}>
        {allow ? "Grant access" : "Revoke access"}
      </Button>)}</div>
    </div>
    <div className="space-y-3 rounded-lg border p-4">
      <h3 className="font-semibold">Academic record scope</h3>
      <Label htmlFor="academic-id">Academic reviewer participant ID</Label>
      <Input id="academic-id" value={academic} onChange={(event) => setAcademic(event.target.value)} />
      <Label htmlFor="academic-record">Participant ID to add or remove</Label>
      <Input id="academic-record" value={participant} onChange={(event) => setParticipant(event.target.value)} />
      <div className="flex gap-2">{[true,false].map((allow) => <Button key={String(allow)} variant="outline" disabled={busy || !academic.trim() || !participant.trim()}
        onClick={() => void save(() => supabase.rpc("set_academic_scope", { staff_code: academic, record_code: participant, allow_access: allow }), allow ? "Record shared with reviewer." : "Record removed from scope.")}>
        {allow ? "Add record" : "Remove record"}
      </Button>)}</div>
    </div>
    <form className="space-y-3 rounded-lg border p-4" onSubmit={(event) => {
      event.preventDefault();
      if (new Date(opens + ":00+05:30") >= new Date(closes + ":00+05:30")) {
        setMessage("The attendance window must close after it opens.");
        return;
      }
      void save(() => supabase.rpc("create_coordinator_session", {
        title, opens_at: opens + ":00+05:30", closes_at: closes + ":00+05:30", person_code: person,
      }), "Attendance session created for the coordinator.");
    }}>
      <h3 className="font-semibold">New coordinator session</h3>
      <p className="text-sm text-muted-foreground">This is assigned to the staff ID entered above. Enter times in IST.</p>
      <Label htmlFor="staff-session">Session name</Label>
      <Input id="staff-session" value={title} required maxLength={120} onChange={(event) => setTitle(event.target.value)} />
      <Label htmlFor="staff-open">Opens (IST)</Label>
      <Input id="staff-open" type="datetime-local" required value={opens} onChange={(event) => setOpens(event.target.value)} />
      <Label htmlFor="staff-close">Closes (IST)</Label>
      <Input id="staff-close" type="datetime-local" required value={closes} onChange={(event) => setCloses(event.target.value)} />
      <Button disabled={busy || !person.trim()} type="submit">Create attendance session</Button>
    </form>
    <p role="status" className="text-sm">{message}</p>
  </section>;
}
