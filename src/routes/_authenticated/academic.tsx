import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";
import { supabase } from "@/integrations/supabase/client";

const rowsSchema = z.array(z.object({ code: z.string(), college: z.string(), branch: z.string(), year: z.string() }));
export const Route = createFileRoute("/_authenticated/academic")({
  head: () => ({ meta: [{ title: "Academic reports | Techkriti 3.0" }, { name: "robots", content: "noindex" }] }),
  loader: async () => {
    const { data, error } = await supabase.rpc("my_academic_scope");
    const parsed = rowsSchema.safeParse(data);
    return { allowed: !error && parsed.success, rows: parsed.success ? parsed.data : [] };
  },
  component: Academic,
});
function Academic() {
  const { allowed, rows } = Route.useLoaderData();
  const colleges = new Map<string, number>();
  for (const row of rows) colleges.set(row.college || "Not provided", (colleges.get(row.college || "Not provided") ?? 0) + 1);
  return <main className="mx-auto max-w-5xl space-y-6 px-5 pb-12 pt-28">
    <h1 className="font-display text-3xl font-bold">Academic reports</h1>
    {!allowed ? <p>This report is restricted to assigned academic accounts.</p> : <>
      <p className="text-sm text-muted-foreground">Only your explicitly assigned records are included. These are not festival-wide totals.</p>
      <section className="glass rounded-xl p-5"><h2 className="text-lg font-bold">{rows.length} assigned participant records</h2>
        <ul className="mt-2 space-y-1">{[...colleges.entries()].map(([name,count]) => <li key={name}>{name}: {count}</li>)}</ul>
      </section>
      {rows.length > 0 && <div className="overflow-x-auto"><table className="w-full text-left text-sm">
        <thead><tr>{["Participant ID","College","Branch","Year"].map((label) => <th scope="col" key={label} className="p-2">{label}</th>)}</tr></thead>
        <tbody>{rows.map((row) => <tr className="border-t" key={row.code}><td className="p-2">{row.code}</td><td className="p-2">{row.college || "—"}</td><td className="p-2">{row.branch || "—"}</td><td className="p-2">{row.year || "—"}</td></tr>)}</tbody>
      </table></div>}
    </>}
  </main>;
}
