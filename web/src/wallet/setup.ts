/**
 * Getting an account ready to use Kola on testnet: exists, trusts KUSD, and
 * holds some. Each step is idempotent, so it is safe to run again.
 */
import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { addTrustline, fundWithFriendbot, getAccountState } from "../contract/account";
import { isPasskey, type Signer } from "../contract/kola";
import { toKolaError } from "../contract/errors";
import { config } from "../config";

export interface SandboxResult {
  ok: boolean;
  message: string;
  hash?: string;
}

export async function callSandbox(body: Record<string, string>): Promise<SandboxResult> {
  const res = await fetch(config.opsUrl, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  const json = (await res.json().catch(() => null)) as SandboxResult | null;
  if (!res.ok || !json?.ok) throw toKolaError(json?.message ?? `Sandbox desk unavailable (${res.status}).`);
  return json;
}

const ENOUGH = 10_000n * 10n ** 7n;

export async function prepareAccount(signer: Signer, opts: { kusd: boolean }, onStep?: (step: string) => void): Promise<void> {
  let state = await getAccountState(signer.address);
  if (isPasskey(signer)) {
    // A passkey account needs no XLM and no trustline: only the KUSD itself.
    if (opts.kusd && (state.kusd ?? 0n) < ENOUGH) {
      onStep?.("Requesting test KUSD");
      await callSandbox({ action: "send-kusd", address: signer.address });
    }
    return;
  }
  if (!state.exists) {
    onStep?.("Funding with test XLM from friendbot");
    await fundWithFriendbot(signer.address);
    state = await getAccountState(signer.address);
  }
  if (state.kusd === null) {
    onStep?.("Adding the KUSD trustline");
    await addTrustline(signer);
  }
  if (opts.kusd && (state.kusd ?? 0n) < ENOUGH) {
    onStep?.("Requesting test KUSD");
    await callSandbox({ action: "send-kusd", address: signer.address });
  }
}

export function useAccountSetup(signer: Signer | null) {
  const qc = useQueryClient();
  const [step, setStep] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  return {
    step,
    error,
    async run(kusd: boolean) {
      if (!signer) return;
      setError(null);
      try {
        await prepareAccount(signer, { kusd }, setStep);
      } catch (err) {
        setError(toKolaError(err).message);
      } finally {
        setStep(null);
        await qc.invalidateQueries();
      }
    },
  };
}
