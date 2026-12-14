import { createFileRoute, useRouter } from "@tanstack/react-router";
import { useState } from "react";
import { z } from "zod";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
const sessionList = z.array(z.object({ id: z.string().uuid(), title: z.string(), opensAt: z.string(), closesAt: z.string(), checkedInAt: z.string().nullable(), checkedOutAt: z.string().nullable(), open: z.boolean() }));
const inIndia = new Intl.DateTimeFormat("en-IN", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Kolkata" });
export const Route = createFileRoute("/_authenticated/coordinator")({
  head: () => ({ meta: [{ title: "Coordinator attendance | Techkriti 3.0" }, { name: "robots", content: "noindex" }] }),
  loader: async () => {
    const { data, error } = await supabase.rpc("my_coordinator_sessions");
    const parsed = sessionList.safeParse(data);
    return { allowed: !error && parsed.success, sessions: parsed.success ? parsed.data : [] };
  },
  component: Coordinator,
});
function Coordinator() {
  const { allowed, sessions } = Route.useLoaderData();
  const router = useRouter();
  const [status, setStatus] = useState("");
  const [busy, setBusy] = useState(false);
  const mark = async (session: string, action: "in" | "out") => {
    setBusy(true);
    try {
      const { data, error } = await supabase.rpc("mark_my_coordinator_attendance", { session, action });
      setStatus(error ? error.message : data ? (action === "in" ? "Check-in recorded." : "Check-out recorded.") : "Already recorded or not available.");
      await router.invalidate();
    } finally { setBusy(false); }
  };
  return <main className="mx-auto max-w-3xl space-y-6 px-5 pb-12 pt-28">
    <h1 className="font-display text-3xl font-bold">Coordinator attendance</h1>
    {!allowed ? <p>This page is restricted to assigned coordinator accounts.</p> :
      <><button type="button" className="text-sm underline" onClick={() => void router.invalidate()}>Refresh sessions</button>
        <p role="status" className="text-sm">{status}</p>
        {!sessions.length && <p>No sessions have been assigned to your account.</p>}
        {sessions.map((session) => <article className="glass space-y-2 rounded-lg p-4" key={session.id}>
          <h2 className="font-semibold">{session.title}</h2>
          <p className="text-sm">{inIndia.format(new Date(session.opensAt))} to {inIndia.format(new Date(session.closesAt))} IST</p>
          <p className="text-sm">{session.checkedInAt ? `Checked in: ${inIndia.format(new Date(session.checkedInAt))} IST` : "Not checked in"}</p>
          {session.checkedOutAt && <p className="text-sm">Checked out: {inIndia.format(new Date(session.checkedOutAt))} IST</p>}
          <Button disabled={busy || !session.open || !!session.checkedOutAt}
            onClick={() => void mark(session.id, session.checkedInAt ? "out" : "in")}>
            {session.checkedOutAt ? "Attendance complete" : session.checkedInAt ? "Check out" : "Check in"}
          </Button>
        </article>)}
      </>}
  </main>;
}
