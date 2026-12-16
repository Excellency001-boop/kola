/**
 * Transaction tray: every write shows its real progress, from the wallet
 * prompt to the ledger it landed in, with the explorer link.
 */
import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { isPasskey, type Signer, type Receipt } from "../contract/kola";
import { toKolaError } from "../contract/errors";
import { links } from "../config";
import { shortHash } from "../lib/address";

type Phase = "signing" | "submitting" | "done" | "failed";

interface TxItem {
  id: number;
  title: string;
  phase: Phase;
  hash?: string;
  error?: string;
  /** Signed by a passkey; the relay submits and pays. */
  passkey: boolean;
}

interface TxValue {
  run<T>(title: string, signer: Signer, action: (s: Signer) => Promise<Receipt<T>>): Promise<Receipt<T> | null>;
}

const TxContext = createContext<TxValue | null>(null);
let nextId = 1;

export function TxProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<TxItem[]>([]);
  const qc = useQueryClient();

  const update = useCallback((id: number, patch: Partial<TxItem>) => {
    setItems((all) => all.map((i) => (i.id === id ? { ...i, ...patch } : i)));
  }, []);

  const dismiss = useCallback((id: number) => setItems((all) => all.filter((i) => i.id !== id)), []);

  const value = useMemo<TxValue>(
    () => ({
      async run(title, signer, action) {
        const id = nextId++;
        const passkey = isPasskey(signer);
        setItems((all) => [...all.slice(-3), { id, title, phase: "submitting", passkey }]);
        // Know when the wallet or passkey is asked to sign, so the tray can say so.
        const watch =
          <A extends unknown[], R>(fn: (...args: A) => Promise<R>) =>
          async (...args: A): Promise<R> => {
            update(id, { phase: "signing" });
            const out = await fn(...args);
            update(id, { phase: "submitting" });
            return out;
          };
        const watched: Signer = isPasskey(signer)
          ? { address: signer.address, passkey: watch(signer.passkey) }
          : { address: signer.address, sign: watch(signer.sign) };
        try {
          const receipt = await action(watched);
          update(id, { phase: "done", hash: receipt.hash });
          setTimeout(() => dismiss(id), 9000);
          // Refresh in the background: the caller (often a navigation) shouldn't wait on every list.
          void qc.invalidateQueries();
          return receipt;
        } catch (err) {
          update(id, { phase: "failed", error: toKolaError(err).message });
          return null;
        }
      },
    }),
    [qc, update, dismiss],
  );

  return (
    <TxContext.Provider value={value}>
      {children}
      <div className="tray" role="status" aria-live="polite">
        {items.map((item) => (
          <div key={item.id} className={`tray-item ${item.phase}`}>
            <span className="tray-mark" aria-hidden />
            <div className="tray-body">
              <div className="tray-title">{item.title}</div>
              <div className="tray-sub">
                {item.phase === "signing" && (item.passkey ? "Confirm with your passkey" : "Waiting for your signature")}
                {item.phase === "submitting" && (item.passkey ? "Relaying to Stellar · the relay pays the fee" : "Simulating and submitting to Stellar")}
                {item.phase === "done" &&
                  (item.hash ? (
                    <>
                      Confirmed ·{" "}
                      <a href={links.tx(item.hash)} target="_blank" rel="noreferrer">
                        {shortHash(item.hash)} ↗
                      </a>
                    </>
                  ) : (
                    "Confirmed"
                  ))}
                {item.phase === "failed" && item.error}
              </div>
            </div>
            {(item.phase === "done" || item.phase === "failed") && (
              <button className="tray-close" onClick={() => dismiss(item.id)} aria-label="Dismiss">
                ×
              </button>
            )}
          </div>
        ))}
      </div>
    </TxContext.Provider>
  );
}

export function useTx(): TxValue {
  const value = useContext(TxContext);
  if (!value) throw new Error("useTx outside TxProvider");
  return value;
}
