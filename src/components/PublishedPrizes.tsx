import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import type { Tables } from "@/integrations/supabase/types";

type Award = Pick<Tables<"event_awards">, "rank" | "award_details" | "cash_inr">;
const inr = new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 0 });
export function PublishedPrizes({ slug, compact = false }: { slug: string; compact?: boolean }) {
  const [awards, setAwards] = useState<Award[]>([]);
  useEffect(() => {
    let live = true;
    setAwards([]);
    void supabase.from("event_awards").select("rank,award_details,cash_inr")
      .eq("event_slug", slug).not("published_at", "is", null)
      .lte("published_at", new Date().toISOString()).order("rank")
      .then(({ data }) => { if (live) setAwards(data ?? []); });
    return () => { live = false; };
  }, [slug]);
  return <section className={compact ? "mt-3 text-sm" : "glass mt-8 rounded-2xl p-6"}>
    {!compact && <h2 className="mb-2 font-display text-xl font-bold">Prizes</h2>}
    {awards.length === 0 ? <p className="text-muted-foreground">Prize Details Coming Soon</p>
      : <ul className="space-y-2">{awards.map((award) => <li key={award.rank}>
        <strong>Rank {award.rank}</strong>{award.cash_inr > 0 && <> · {inr.format(award.cash_inr)}</>}
        {award.award_details && <> · {award.award_details}</>}
      </li>)}</ul>}
  </section>;
}
