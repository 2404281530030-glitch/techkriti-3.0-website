import { useEffect, useState } from "react";
import { adminClient as supabase } from "@/lib/admin-client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import type { Tables } from "@/integrations/supabase/types";

export function AdminVoting() {
  const [rounds,setRounds]=useState<Tables<"festival_elections">[]>([]);
  const [id,setId]=useState("");
  const [title,setTitle]=useState("");
  const [opens,setOpens]=useState("");
  const [closes,setCloses]=useState("");
  const [team,setTeam]=useState("");
  const [participant,setParticipant]=useState("");
  const [enrollment,setEnrollment]=useState("");
  const [busy,setBusy]=useState(false);
  const [message,setMessage]=useState("");
  const selected=rounds.find((round)=>round.id===id);
  async function load() { const {data}=await supabase.from("festival_elections").select("*").order("opens_at",{ascending:false}); setRounds(data??[]); }
  useEffect(()=>{ void load(); },[]);
  async function save(action:()=>PromiseLike<{error:{message:string}|null}>, success:string) {
    setBusy(true);
    try {
      const {error}=await action();
      setMessage(error?error.message:success);
      if(!error) await load();
    } catch {setMessage("The change could not be saved.");}
    finally {setBusy(false);}
  }
  return <section className="max-w-2xl space-y-5">
    <h2 className="font-display text-xl font-bold">Student voting setup</h2>
    <form className="space-y-3 rounded border p-4" onSubmit={(e)=>{e.preventDefault();void save(()=>supabase.from("festival_elections").insert({
      title:title.trim(),opens_at:opens+":00+05:30",closes_at:closes+":00+05:30",
    }),"Draft ballot created.");}}>
      <Label htmlFor="ballot-title">Ballot title</Label><Input id="ballot-title" required value={title} onChange={(e)=>setTitle(e.target.value)} />
      <Label htmlFor="ballot-open">Opens (IST)</Label><Input id="ballot-open" required type="datetime-local" value={opens} onChange={(e)=>setOpens(e.target.value)} />
      <Label htmlFor="ballot-close">Closes (IST)</Label><Input id="ballot-close" required type="datetime-local" value={closes} onChange={(e)=>setCloses(e.target.value)} />
      <Button disabled={busy} type="submit">Create draft ballot</Button>
    </form>
    <Label htmlFor="ballot-id">Manage ballot</Label>
    <select className="block w-full rounded border bg-background p-2" id="ballot-id" value={id} onChange={(e)=>setId(e.target.value)}>
      <option value="">Select a ballot</option>{rounds.map((round)=><option key={round.id} value={round.id}>{round.title}</option>)}
    </select>
    {selected && <div className="space-y-4 rounded border p-4">
      <Label htmlFor="ballot-team">Team name</Label><Input id="ballot-team" value={team} onChange={(e)=>setTeam(e.target.value)} />
      <Button disabled={busy||!team.trim()} onClick={()=>void save(()=>supabase.from("festival_election_options").insert({election_id:id,label:team.trim()}),"Ballot option added.")}>Add team</Button>
      <p className="text-sm">Use only an approved college voter list. Eligibility must be set before the ballot opens.</p>
      <Label htmlFor="ballot-user">Participant ID</Label><Input id="ballot-user" value={participant} onChange={(e)=>setParticipant(e.target.value)} />
      <Label htmlFor="ballot-erp">Verified enrollment ID</Label><Input id="ballot-erp" value={enrollment} autoComplete="off" onChange={(e)=>setEnrollment(e.target.value)} />
      <Button disabled={busy||!participant.trim()||!enrollment.trim()} onClick={()=>void save(()=>supabase.rpc("enroll_festival_voter",{election:id,participant_code:participant,enrollment_code:enrollment}),"Voter eligibility saved.")}>Allow voter</Button>
      <div className="flex flex-wrap gap-2">
        <Button variant="outline" disabled={busy} onClick={()=>void save(()=>supabase.from("festival_elections").update({enabled:!selected.enabled}).eq("id",id),"Voting visibility updated.")}>{selected.enabled?"Disable ballot":"Enable ballot"}</Button>
        <Button variant="outline" disabled={busy||Date.parse(selected.closes_at)>Date.now()} onClick={()=>void save(()=>supabase.from("festival_elections").update({publish_results:!selected.publish_results}).eq("id",id),"Result visibility updated.")}>{selected.publish_results?"Hide results":"Publish totals"}</Button>
      </div>
    </div>}
    {message&&<p role="status">{message}</p>}
  </section>;
}
