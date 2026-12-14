import { useEffect, useState } from "react";
import { z } from "zod";
import { Button } from "@/components/ui/button";
import { supabase } from "@/integrations/supabase/client";

const passResponse = z.object({ token: z.string().regex(/^[0-9a-f]{64}$/), expiresAt: z.string() });
type Pass = { image: string; token: string; expires: number };

export function GatePass() {
  const [pass, setPass] = useState<Pass | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const create = async () => {
    setPass(null);
    setBusy(true);
    setError("");
    try {
      const { data, error: issueError } = await supabase.rpc("issue_my_gate_token");
      if (issueError) throw new Error(issueError.message);
      const parsed = passResponse.parse(data);
      const expires = Date.parse(parsed.expiresAt);
      if (!Number.isFinite(expires) || expires <= Date.now()) throw new Error("The pass expired. Try again.");
      const { default: QRCode } = await import("qrcode");
      const image = await QRCode.toDataURL(parsed.token, { width: 256, margin: 4, errorCorrectionLevel: "M" });
      setPass({ image, token: parsed.token, expires });
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Could not create an entry pass.");
    } finally {
      setBusy(false);
    }
  };
  useEffect(() => {
    if (!pass) return;
    const timer = window.setTimeout(() => { setPass(null); setError("This pass expired. Generate a new one."); }, Math.max(0, pass.expires - Date.now()));
    return () => window.clearTimeout(timer);
  }, [pass]);
  return (
    <section className="glass mt-8 space-y-3 rounded-xl p-5" aria-labelledby="entry-pass-heading">
      <h2 id="entry-pass-heading" className="font-display text-lg font-bold">Festival entry pass</h2>
      <p className="text-sm text-muted-foreground">Generate this once you reach the gate. It works once and expires in five minutes.</p>
      <Button type="button" variant="outline" onClick={create} disabled={busy}>
        {busy ? "Generating…" : pass ? "Generate a new pass" : "Generate entry QR"}
      </Button>
      {error && <p role="status" className="text-sm">{error}</p>}
      {pass && <div className="space-y-2">
        <img className="rounded-lg bg-white" width={256} height={256} src={pass.image} alt="Single-use festival entry QR" />
        <details><summary className="cursor-pointer text-sm">Gate code if scanning fails</summary><code className="break-all text-sm">{pass.token}</code></details>
      </div>}
    </section>
  );
}
