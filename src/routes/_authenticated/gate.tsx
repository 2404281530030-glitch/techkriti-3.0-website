import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import { z } from "zod";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

const admissionSchema = z.object({ admissionId: z.string().uuid(), participantCode: z.string(), name: z.string() });
type Admission = z.infer<typeof admissionSchema>;
type Scanner = { stop(): void };

export const Route = createFileRoute("/_authenticated/gate")({
  head: () => ({ meta: [{ title: "Gate verification | Techkriti 3.0" }, { name: "robots", content: "noindex" }] }),
  loader: async () => {
    const { data } = await supabase.rpc("can_operate_gate");
    return { allowed: data === true };
  },
  component: Gate,
});

function Gate() {
  const { allowed } = Route.useLoaderData();
  const video = useRef<HTMLVideoElement>(null);
  const controls = useRef<Scanner | null>(null);
  const scanVersion = useRef(0);
  const verifying = useRef(false);
  const [camera, setCamera] = useState(false);
  const [code, setCode] = useState("");
  const [admission, setAdmission] = useState<Admission | null>(null);
  const [busy, setBusy] = useState(false);
  const [issued, setIssued] = useState(false);
  const [message, setMessage] = useState("");

  function stopCamera() {
    scanVersion.current++;
    controls.current?.stop();
    controls.current = null;
    setCamera(false);
  }
  useEffect(() => () => { scanVersion.current++; controls.current?.stop(); }, []);

  async function verify(raw: string) {
    if (verifying.current) return;
    const token = raw.trim();
    if (!/^[0-9a-f]{64}$/.test(token)) {
      setMessage("This is not a Techkriti entry code.");
      return;
    }
    verifying.current = true;
    setBusy(true);
    setAdmission(null);
    setIssued(false);
    setMessage("");
    try {
      const { data, error } = await supabase.rpc("admit_gate_token", { token });
      if (error) throw new Error(error.message);
      setAdmission(admissionSchema.parse(data));
      setCode("");
      setMessage("Entry recorded.");
    } catch (failure) {
      setMessage(failure instanceof Error ? failure.message : "Could not verify entry.");
    } finally {
      verifying.current = false;
      setBusy(false);
    }
  }

  async function startCamera() {
    if (camera) return;
    const id = ++scanVersion.current;
    setCamera(true);
    setMessage("");
    try {
      const { BrowserQRCodeReader } = await import("@zxing/browser");
      const element = video.current;
      if (!element || id !== scanVersion.current) return;
      const scanner = await new BrowserQRCodeReader().decodeFromConstraints(
        { video: { facingMode: { ideal: "environment" } }, audio: false },
        element,
        (result, _error, scanControls) => {
          if (!result || id !== scanVersion.current) return;
          scanControls.stop();
          stopCamera();
          void verify(result.getText());
        },
      );
      if (id === scanVersion.current) controls.current = scanner;
      else scanner.stop();
    } catch {
      if (id !== scanVersion.current) return;
      stopCamera();
      setMessage("Camera unavailable. Enter the participant's gate code instead.");
    }
  }

  async function issueCard(id: string) {
    setBusy(true);
    try {
      const { data, error } = await supabase.rpc("record_gate_card", { admission_id: id });
      if (error) throw new Error(error.message);
      setIssued(true);
      setMessage(data ? "ID card issuance recorded." : "ID card was already marked as issued.");
    } catch (failure) {
      setMessage(failure instanceof Error ? failure.message : "Could not record ID issuance.");
    } finally { setBusy(false); }
  }

  return <main className="mx-auto max-w-xl space-y-6 px-5 pb-12 pt-28">
    <h1 className="font-display text-3xl font-bold">Gate verification</h1>
    {!allowed ? <p>Only assigned gate staff and festival admins can access this page.</p> : <>
      <div className="glass space-y-4 rounded-xl p-5">
        <div className="flex flex-wrap gap-2">
          <Button disabled={camera || busy} onClick={startCamera}>Scan entry QR</Button>
          {camera && <Button variant="outline" onClick={stopCamera}>Stop camera</Button>}
        </div>
        <video ref={video} className={camera ? "max-h-72 w-full rounded-lg" : "hidden"} muted playsInline aria-label="Gate camera preview" />
        <form className="space-y-2" onSubmit={(event) => { event.preventDefault(); stopCamera(); void verify(code); }}>
          <Label htmlFor="gate-code">Or enter gate code</Label>
          <Input id="gate-code" value={code} onChange={(event) => setCode(event.target.value)} autoComplete="off" spellCheck={false} maxLength={66} />
          <Button type="submit" variant="outline" disabled={busy || !code.trim()}>Verify and record entry</Button>
        </form>
      </div>
      <p role="status" className="text-sm">{message}</p>
      {admission && <div className="glass space-y-3 rounded-xl p-5">
        <p className="font-semibold">{admission.name}</p>
        <p className="font-mono text-sm">{admission.participantCode}</p>
        <Button disabled={busy || issued} onClick={() => issueCard(admission.admissionId)}>
          {issued ? "ID issued" : "Mark physical ID issued"}
        </Button>
      </div>}
    </>}
  </main>;
}
