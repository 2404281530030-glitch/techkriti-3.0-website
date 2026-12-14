import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { z } from "zod";
import { Button } from "@/components/ui/button";
import { supabase } from "@/integrations/supabase/client";

const ballotsSchema = z.array(z.object({
  id:z.string().uuid(),title:z.string(),closesAt:z.string(),open:z.boolean(),
  eligible:z.boolean(),voted:z.boolean(),results:z.boolean(),
  options:z.array(z.object({id:z.string().uuid(),label:z.string(),votes:z.number().int().nullable()})),
}));
type Ballot = z.infer<typeof ballotsSchema>[number];
const indiaTime = new Intl.DateTimeFormat("en-IN", { dateStyle:"medium", timeStyle:"short", timeZone:"Asia/Kolkata" });
export const Route=createFileRoute("/vote")({
  head:()=>({meta:[{title:"Student voting | Techkriti 3.0"}]}),
  component:VotePage,
});
function VotePage() {
  const review=import.meta.env["VITE_TECHKRITI_REVIEW_ONLY"]==="true";
  const [ballots,setBallots]=useState<Ballot[]>([]);
  const [selected,setSelected]=useState<Record<string,string>>({});
  const [busy,setBusy]=useState(false);
  const [status,setStatus]=useState("");
  async function load() {
    if (review) return;
    try {
      const {data,error}=await supabase.rpc("get_festival_ballots");
      const parsed=ballotsSchema.safeParse(data);
      if(error || !parsed.success) { setStatus("Could not load voting. Try again later."); return; }
      setBallots(parsed.data);
    } catch { setStatus("Voting is not available right now."); }
  }
  useEffect(()=>{void load();},[review]);
  async function vote(election:string) {
    const choice=selected[election];
    if(!choice)return;
    setBusy(true);
    try {
      const {data,error}=await supabase.rpc("cast_festival_vote",{election,selection:choice});
      setStatus(error?error.message:data?"Your vote is recorded. It cannot be changed.":"A vote was already recorded for this ballot.");
      await load();
    } catch {setStatus("Could not submit your vote.");}
    finally {setBusy(false);}
  }
  return <main className="mx-auto max-w-3xl space-y-5 px-5 pb-12 pt-28">
    <h1 className="font-display text-3xl font-bold">Student voting</h1>
    <p>Only verified accounts on the approved voter list can vote. Each eligible participant has one vote per ballot.</p>
    {review && <p>Voting is disabled in this review build.</p>}
    {!review && ballots.length===0 && <p>No ballots are open and no results have been published.</p>}
    {status && <p role="status">{status}</p>}
    {ballots.map((ballot)=><article className="glass space-y-3 rounded-xl p-5" key={ballot.id}>
      <h2 className="font-display text-xl font-bold">{ballot.title}</h2>
      <p className="text-sm">{ballot.results?"Published totals":`Closes ${indiaTime.format(new Date(ballot.closesAt))} IST`}</p>
      {ballot.results ? <ul className="space-y-2">{ballot.options.map((option)=><li key={option.id}>{option.label}: {option.votes} votes</li>)}</ul> :
       ballot.voted ? <p>Your vote is recorded.</p> :
       !ballot.eligible ? <p><Link className="underline" to="/auth">Sign in</Link> with your approved account to vote.</p> :
       <form className="space-y-3" onSubmit={(event)=>{event.preventDefault();void vote(ballot.id);}}>
         <fieldset className="space-y-2"><legend>Choose one team</legend>{ballot.options.map((option)=><label key={option.id} className="flex items-center gap-2">
           <input name={ballot.id} type="radio" value={option.id} checked={selected[ballot.id]===option.id}
             onChange={()=>setSelected({...selected,[ballot.id]:option.id})} />{option.label}
         </label>)}</fieldset>
         <Button disabled={busy||!selected[ballot.id]} type="submit">Cast final vote</Button>
       </form>}
    </article>)}
  </main>;
}
