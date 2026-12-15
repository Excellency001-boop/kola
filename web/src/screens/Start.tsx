import { useState } from "react";
import { useNavigate } from "react-router";
import { useInvoices } from "../data/queries";
import { localSigner, useSession, type Role } from "../wallet/session";
import { prepareAccount, callSandbox } from "../wallet/setup";
import { kola } from "../contract/kola";
import { toKolaError } from "../contract/errors";
import { formatAmount } from "../lib/money";
import { shortAddress } from "../lib/address";
import { config, links } from "../config";

type StepState = "todo" | "doing" | "done" | "failed";
interface Step {
  label: string;
  state: StepState;
  note?: string;
}

const STEPS = [
  "Create three testnet accounts in this browser",
  "Fund with test XLM and add KUSD trustlines",
  "Send test KUSD to buyer and funder",
  "Kola registers your buyer (admin signature)",
  "Buyer accepts its registration (buyer signature)",
];

export function Start() {
  const { session, connectWallet, createSandbox, setRole } = useSession();
  const navigate = useNavigate();
  const { data: invoices } = useInvoices();
  const [names, setNames] = useState<Record<Role, string>>({ supplier: "Ikeja Print & Pack Ltd", buyer: "Apapa Foods Ltd", funder: "Test Capital" });
  const [steps, setSteps] = useState<Step[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  const funded = (invoices ?? []).filter((i) => i.fundedAt !== null);
  const volume = funded.reduce((s, i) => s + i.faceValue, 0n);
  const repaid = (invoices ?? []).filter((i) => i.status === "Repaid").length;

  async function runSandbox() {
    setError(null);
    const list: Step[] = STEPS.map((label) => ({ label, state: "todo" }));
    const mark = (i: number, state: StepState, note?: string) => {
      list[i] = { ...list[i]!, state, note };
      setSteps([...list]);
    };
    setSteps([...list]);
    let i = 0;
    try {
      mark(0, "doing");
      const accounts = createSandbox(names);
      mark(0, "done", `${shortAddress(accounts.supplier.address)}, ${shortAddress(accounts.buyer.address)}, ${shortAddress(accounts.funder.address)}`);
      const local = (r: Role) => localSigner(accounts[r]);
      const all: Role[] = ["supplier", "buyer", "funder"];
      i = 1;
      mark(1, "doing");
      await Promise.all(all.map((r) => prepareAccount(local(r), { kusd: false })));
      mark(1, "done");
      i = 2;
      mark(2, "doing");
      for (const r of ["buyer", "funder"] as Role[]) await callSandbox({ action: "send-kusd", address: accounts[r].address });
      mark(2, "done", "25,000 KUSD each");
      i = 3;
      mark(3, "doing");
      const reg = await callSandbox({ action: "onboard-buyer", address: accounts.buyer.address, name: names.buyer });
      mark(3, "done", reg.hash ? `tx ${reg.hash.slice(0, 8)}…` : reg.message);
      i = 4;
      mark(4, "doing");
      const acc = await kola.acceptRegistration(local("buyer"));
      mark(4, "done", `tx ${acc.hash.slice(0, 8)}…`);
    } catch (err) {
      mark(i, "failed");
      setError(toKolaError(err).message);
    }
  }

  const done = steps?.every((s) => s.state === "done");

  return (
    <div className="start">
      <section className="start-l">
        <div className="brand" style={{ padding: 0 }}>
          <div className="brand-mark" />
          <div className="brand-name">Kola</div>
          <div className="net" style={{ marginLeft: 10 }}>TESTNET</div>
        </div>
        <h1>
          Get paid for your invoice <em>today</em>, because your buyer said so on-chain.
        </h1>
        <p className="lede">
          African suppliers wait 60 to 120 days to be paid by the big companies they sell to. Kola lets the buyer confirm the invoice on Stellar, so a funder can pay the supplier now and collect from the buyer later, in stablecoins, with no one holding the money in between.
        </p>
        <ol className="flow">
          <li><b>Supplier</b><span>issues an invoice to a verified buyer and locks its document hash</span></li>
          <li><b>Buyer</b><span>confirms it from its own wallet; the debt is now acknowledged on-chain</span></li>
          <li><b>Funder</b><span>pays the supplier, say 97%, and takes the claim</span></li>
          <li><b>Buyer</b><span>repays 100% to the funder on the due date, building a public record</span></li>
        </ol>
        <div className="live">
          <div><span className="num">{invoices?.length ?? "…"}</span><span className="muted">invoices on the contract</span></div>
          <div><span className="num">{formatAmount(volume, { decimals: 0 })}</span><span className="muted">KUSD funded</span></div>
          <div><span className="num">{repaid}</span><span className="muted">repaid</span></div>
        </div>
        <p className="note" style={{ marginTop: 16 }}>
          Contract <a className="link mono" href={links.account(config.kolaId)} target="_blank" rel="noreferrer">{shortAddress(config.kolaId, 6, 6)}</a> · immutable · source and tests in the repo
        </p>
      </section>

      <section className="start-r">
        {session.kind !== "none" && !steps && (
          <div className="entry">
            <h2>Welcome back</h2>
            <p>{session.kind === "sandbox" ? `Test accounts for ${session.names.supplier}, ${session.names.buyer} and ${session.names.funder}.` : `Wallet ${shortAddress(session.address)}.`}</p>
            <button className="btn ink" onClick={() => navigate("/supplier")}>Continue</button>
          </div>
        )}

        <div className="entry">
          <h2>Try the whole flow yourself</h2>
          <p>
            We create a supplier, a buyer and a funder in this browser, fund them on testnet, and onboard the buyer. Then you play all three parts. About a minute; every step is a real transaction.
          </p>
          {!steps && (
            <>
              <div style={{ display: "grid", gap: 8, gridTemplateColumns: "1fr 1fr 1fr", marginBottom: 12 }}>
                {(["supplier", "buyer", "funder"] as Role[]).map((r) => (
                  <div key={r} className="field">
                    <span className="eyebrow">{r}</span>
                    <input className="input" value={names[r]} onChange={(e) => setNames({ ...names, [r]: e.target.value })} />
                  </div>
                ))}
              </div>
              <button className="btn kola" onClick={() => void runSandbox()}>Create test accounts</button>
            </>
          )}
          {steps && (
            <ul className="steps">
              {steps.map((s) => (
                <li key={s.label} className={s.state}>
                  <i />
                  <span>{s.label}</span>
                  <span className="mono">{s.note}</span>
                </li>
              ))}
            </ul>
          )}
          {error && <p className="bad" style={{ marginTop: 10 }}>{error} <button className="btn sm" onClick={() => void runSandbox()}>Try again</button></p>}
          {done && (
            <button className="btn ink" style={{ marginTop: 14 }} onClick={() => { setRole("supplier"); navigate("/supplier/new"); }}>
              Start as {names.supplier} →
            </button>
          )}
        </div>

        <div className="entry">
          <h2>Use your own wallet</h2>
          <p>Freighter, xBull, Lobstr, Albedo, Hana and others, on testnet. One address plays whichever role you pick.</p>
          <button
            className="btn"
            onClick={async () => {
              try {
                await connectWallet();
                navigate("/funder");
              } catch (err) {
                setError(toKolaError(err).message);
              }
            }}
          >
            Connect wallet
          </button>
          <button className="btn ghost" style={{ marginLeft: 6 }} onClick={() => navigate("/activity")}>
            Just look around
          </button>
        </div>
      </section>
    </div>
  );
}
