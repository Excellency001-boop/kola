import { useState, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link, useSearchParams } from "react-router";
import { Page } from "./Shell";
import { useInvoices } from "../data/queries";
import { findInvoiceForDocument, getInvoice, server, type Invoice } from "../contract/kola";
import { DocumentDrop, type HashedFile } from "../ui/DocumentDrop";
import { Amount, Copy, Party, StatusLabel, Unavailable } from "../ui/bits";
import { fromHex, sha256, shortAddress, toHex } from "../lib/address";
import { invoiceRef } from "../lib/refs";
import { date, dateTime } from "../lib/time";
import { config, links } from "../config";

const HEX = /^(?:0x)?([0-9a-f]{64})$/i;

/** The digest from the URL, so a result can be shared as a link. */
function useDigest(): [string | null, (hex: string | null) => void] {
  const [params, setParams] = useSearchParams();
  const raw = params.get("h");
  const hex = raw && HEX.test(raw) ? raw.replace(HEX, "$1").toLowerCase() : null;
  return [hex, (next) => setParams(next ? { h: next } : {}, { replace: true })];
}

interface Lookup {
  /** The invoice the contract's document lock points to, read from the contract itself. */
  locked: Invoice | null;
  ledger: number;
  at: number;
}

/**
 * The lock is the contract's own answer: `invoice_for_doc` reads the
 * DocHash(hash) entry that `create_invoice` writes and only cancel or reject
 * removes. The invoice list adds history the lock no longer points to.
 */
async function lookup(hex: string): Promise<Lookup> {
  const [id, latest] = await Promise.all([findInvoiceForDocument(fromHex(hex)), server.getLatestLedger()]);
  const locked = id == null ? null : await getInvoice(id);
  return { locked, ledger: latest.sequence, at: Math.floor(Date.now() / 1000) };
}

export function Verify() {
  const [digest, setDigest] = useDigest();
  const [file, setFile] = useState<HashedFile | null>(null);
  const [pasted, setPasted] = useState("");
  const { data: invoices } = useInvoices();
  const check = useQuery({ queryKey: ["doc", digest], queryFn: () => lookup(digest!), enabled: !!digest, staleTime: 10_000 });
  const history = digest ? (invoices ?? []).filter((i) => i.docHash === digest) : [];
  const shownFile = file && file.hex === digest ? file : null;

  const choose = (f: HashedFile | null) => {
    setFile(f);
    setDigest(f?.hex ?? null);
  };

  const pastedHex = HEX.exec(pasted.trim())?.[1]?.toLowerCase();

  return (
    <Page crumbs={<b>Verify a document</b>}>
      <div className="head-row">
        <div>
          <h1>Has this invoice been financed?</h1>
          <p className="sub">
            Paying out twice against one invoice is the oldest fraud in trade finance. Kola locks every invoice document to a single
            claim on-chain, so anyone can check one here: a bank, a lender, an auditor. No account and no wallet needed.
          </p>
        </div>
      </div>

      <div className="verify">
        <div className="verify-main">
          <DocumentDrop
            value={shownFile}
            onChange={choose}
            prompt="Drop the invoice file here, or click to choose. It is hashed in this browser; the file never leaves your device."
          />
          <form
            className="verify-paste"
            onSubmit={(e) => {
              e.preventDefault();
              if (pastedHex) {
                setFile(null);
                setDigest(pastedHex);
              }
            }}
          >
            <span className="eyebrow">or a SHA-256</span>
            <input
              className="input num"
              value={pasted}
              spellCheck={false}
              placeholder="64 hex characters"
              onChange={(e) => setPasted(e.target.value)}
              aria-invalid={pasted.trim() !== "" && !pastedHex}
            />
            <button className="btn" disabled={!pastedHex}>Check</button>
          </form>
          <Samples onPick={choose} />

          {digest && (
            <div className="verdict-wrap" key={digest}>
              <Digest hex={digest} name={shownFile?.name} />
              {check.isError ? (
                <Unavailable retrying={check.isFetching} onRetry={() => void check.refetch()} />
              ) : !check.data || !invoices ? (
                <div className="verdict pending">
                  <span className="skel" style={{ width: "46%" }} />
                  <span className="skel" style={{ width: "72%" }} />
                </div>
              ) : (
                <Verdict lookup={check.data} history={history} digest={digest} />
              )}
            </div>
          )}
        </div>

        <aside>
          <div className="panel">
            <div className="panel-h"><h3>How the check works</h3></div>
            <ol className="how">
              <li>
                <b>Your browser hashes the file.</b> SHA-256 turns any document into 64 characters. Change one comma and the hash changes
                completely.
              </li>
              <li>
                <b>The contract holds one lock per hash.</b> Issuing an invoice writes its document hash into contract storage, and a
                second invoice with the same hash is refused (error 14, <span className="mono">DuplicateDocument</span>).
              </li>
              <li>
                <b>This page reads that lock directly</b> from Stellar RPC: a simulated call, no transaction and no fee. Kola runs no
                server in between that could say otherwise.
              </li>
            </ol>
          </div>
          {digest && check.data && <RawRead hex={digest} lookup={check.data} />}
        </aside>
      </div>
    </Page>
  );
}

/** Seeded sample invoices, so the check can be tried without a file at hand. */
function Samples({ onPick }: { onPick(f: HashedFile): void }) {
  const { data } = useQuery({
    queryKey: ["samples"],
    queryFn: async () => (await fetch("/samples/manifest.json")).json() as Promise<Record<string, string>>,
    staleTime: Infinity,
  });
  const [busy, setBusy] = useState<string | null>(null);
  const names = Object.values(data ?? {}).slice(0, 4);
  if (names.length === 0) return null;
  const pick = async (name: string) => {
    setBusy(name);
    try {
      const bytes = await (await fetch(`/samples/${name}`)).arrayBuffer();
      const hash = await sha256(bytes);
      onPick({ name, size: bytes.byteLength, hash, hex: toHex(hash) });
    } finally {
      setBusy(null);
    }
  };
  return (
    <div className="verify-samples">
      <span className="muted">No invoice at hand? Try a sample:</span>
      {names.map((n) => (
        <button key={n} className="chip mono" disabled={!!busy} onClick={() => void pick(n)}>
          {busy === n ? "hashing…" : n}
        </button>
      ))}
    </div>
  );
}

/** The digest, written out a character at a time as it is computed. */
function Digest({ hex, name }: { hex: string; name?: string }) {
  return (
    <div className="digest">
      <div className="digest-h">
        <span className="eyebrow">
          sha-256{name && <> of <span className="digest-name">{name}</span></>}
        </span>
        <Copy text={hex} />
      </div>
      <div className="digest-v" aria-label={hex}>
        {hex.match(/.{8}/g)!.map((group, g) => (
          <span key={g}>
            {[...group].map((c, i) => (
              <i key={i} style={{ animationDelay: `${(g * 8 + i) * 6}ms` }}>{c}</i>
            ))}
          </span>
        ))}
      </div>
    </div>
  );
}

type Tone = "kola" | "warn" | "ok";

function headline(inv: Invoice): { tone: Tone; tag: string; title: ReactNode; body: ReactNode } {
  const ref = <span className="nowrap">{invoiceRef(inv.id)}</span>;
  switch (inv.status) {
    case "Issued":
      return {
        tone: "warn",
        tag: "Pledged on Kola",
        title: <>Issued on Kola as {ref}, waiting for the buyer</>,
        body: "The supplier has offered this invoice for financing here. It is not funded yet, but it is spoken for: do not finance it anywhere else.",
      };
    case "Confirmed":
      return {
        tone: "warn",
        tag: "Pledged on Kola",
        title: <>Confirmed by the buyer as {ref}, open to funders</>,
        body: "The buyer has acknowledged this debt on-chain and a funder can pay for it at any moment. Financing it elsewhere would be a second claim on one debt.",
      };
    case "Funded":
      return {
        tone: "kola",
        tag: "Already financed",
        title: <>Financed on Kola as {ref}</>,
        body: "A funder has paid for this invoice and holds the claim. The buyer owes the face value to that funder. Do not finance it again.",
      };
    case "Repaid":
      return {
        tone: "kola",
        tag: "Financed and settled",
        title: <>Financed and repaid on Kola as {ref}</>,
        body: "This invoice was financed and the buyer has paid the funder in full. The lock stays forever: this document can never be financed on Kola again.",
      };
    case "Defaulted":
      return {
        tone: "kola",
        tag: "Financed, in default",
        title: <>Financed on Kola as {ref} and in default</>,
        body: "The buyer did not pay by the end of the grace period. The funder still holds the claim, and the default is on the buyer's public record.",
      };
    default:
      // Rejected and cancelled invoices release their lock, so they never come back as the locked one.
      return { tone: "ok", tag: "Not financed", title: ref, body: null };
  }
}

function Verdict({ lookup, history, digest }: { lookup: Lookup; history: Invoice[]; digest: string }) {
  const locked = lookup.locked;
  const earlier = history.filter((i) => i.id !== locked?.id);
  const share = `${location.origin}/verify?h=${digest}`;

  if (locked) {
    const h = headline(locked);
    return (
      <div className={`verdict ${h.tone}`}>
        <div className="verdict-top">
          <span className="verdict-tag">{h.tag}</span>
          <Copy text={share} label="Copy link" />
        </div>
        <h2>{h.title}</h2>
        <p>{h.body}</p>
        <div className="verdict-card">
          <div>
            <div className="doc-k">Invoice</div>
            <Link className="link num" to={`/invoice/${locked.id}`}>{invoiceRef(locked.id)} →</Link>
          </div>
          <div>
            <div className="doc-k">Face value</div>
            <Amount value={locked.faceValue} unit />
          </div>
          <div>
            <div className="doc-k">Status</div>
            <StatusLabel status={locked.status} />
          </div>
          <div>
            <div className="doc-k">Supplier</div>
            <Party address={locked.supplier} />
          </div>
          <div>
            <div className="doc-k">Buyer</div>
            <Link to={`/buyers/${locked.buyer}`}><Party address={locked.buyer} /></Link>
          </div>
          <div>
            <div className="doc-k">{locked.funder ? "Claim held by" : "Due"}</div>
            {locked.funder ? <Party address={locked.funder} /> : <span className="num">{date(locked.dueDate)}</span>}
          </div>
        </div>
        <Earlier list={earlier} />
        <Footnote lookup={lookup} />
      </div>
    );
  }

  if (earlier.length > 0) {
    return (
      <div className="verdict ok">
        <div className="verdict-top">
          <span className="verdict-tag">Not financed</span>
          <Copy text={share} label="Copy link" />
        </div>
        <h2>No live claim, but Kola has seen this document</h2>
        <p>
          It was issued before and then withdrawn or rejected, which releases the lock. Nobody holds a claim on it today. Ask the
          supplier why the earlier one did not go through.
        </p>
        <Earlier list={earlier} open />
        <Footnote lookup={lookup} />
      </div>
    );
  }

  return (
    <div className="verdict ok">
      <div className="verdict-top">
        <span className="verdict-tag">Not on Kola</span>
        <Copy text={share} label="Copy link" />
      </div>
      <h2>No invoice on Kola carries this document</h2>
      <p>
        Nothing on contract {shortAddress(config.kolaId)} is locked to this hash, and it never has been. Once a supplier issues it on Kola,
        no one can issue it again.
      </p>
      <Footnote lookup={lookup} />
    </div>
  );
}

function Earlier({ list, open }: { list: Invoice[]; open?: boolean }) {
  if (list.length === 0) return null;
  return (
    <details className="earlier" open={open}>
      <summary>{list.length === 1 ? "1 earlier invoice" : `${list.length} earlier invoices`} with this document</summary>
      <ul>
        {list.map((i) => (
          <li key={i.id}>
            <Link className="link num" to={`/invoice/${i.id}`}>{invoiceRef(i.id)}</Link>
            <StatusLabel status={i.status} />
            <span className="muted">{i.closedAt ? date(i.closedAt) : date(i.createdAt)}</span>
          </li>
        ))}
      </ul>
    </details>
  );
}

function Footnote({ lookup }: { lookup: Lookup }) {
  return (
    <div className="verdict-foot mono">
      Read from contract storage at ledger {lookup.ledger.toLocaleString("en-US")} · {dateTime(lookup.at)}
    </div>
  );
}

/** The exact read behind the verdict, for anyone who wants to repeat it. */
function RawRead({ hex, lookup }: { hex: string; lookup: Lookup }) {
  const cli = `stellar contract invoke --network testnet --id ${config.kolaId} --source-account ${config.relayer} --send no -- invoice_for_doc --doc_hash ${hex}`;
  return (
    <div className="panel">
      <div className="panel-h">
        <h3>The read</h3>
        <Copy text={cli} label="Copy CLI" />
      </div>
      <dl className="raw">
        <dt>contract</dt>
        <dd><a className="link" href={links.account(config.kolaId)} target="_blank" rel="noreferrer">{shortAddress(config.kolaId, 4, 4)}</a></dd>
        <dt>fn</dt>
        <dd>invoice_for_doc</dd>
        <dt>doc_hash</dt>
        <dd title={hex}>{hex.slice(0, 10)}…{hex.slice(-8)}</dd>
        <dt>returns</dt>
        <dd className={lookup.locked ? "hit" : ""}>{lookup.locked ? `Some(${lookup.locked.id})` : "None"}</dd>
        <dt>ledger</dt>
        <dd>{lookup.ledger.toLocaleString("en-US")}</dd>
      </dl>
      <p className="note panel-b" style={{ paddingTop: 0 }}>
        Same answer from the command line. <span className="mono">--send no</span> only simulates, so any public address works as the source and no key is needed.
      </p>
    </div>
  );
}
