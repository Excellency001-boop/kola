import { useEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from "react";
import { useNavigate } from "react-router";
import { useBuyers, useInvoices } from "../data/queries";
import { useSession, type Role } from "../wallet/session";
import { directory } from "../wallet/directory";
import type { Invoice } from "../contract/kola";
import { formatAmount } from "../lib/money";
import { invoiceRef } from "../lib/refs";
import { shortAddress } from "../lib/address";
import { config, links } from "../config";
import { statusLabel } from "./bits";

interface Item {
  id: string;
  group: "Go to" | "Invoices" | "Buyers" | "Check" | "Role" | "On-chain";
  label: string;
  hint?: string;
  run(): void;
}

const HEX = /^(?:0x)?[0-9a-f]{64}$/i;
const isMac = typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform);
export const paletteKey = isMac ? "⌘K" : "Ctrl K";

/** Opens on ⌘K / Ctrl+K anywhere, or "/" when not typing. */
export function usePaletteHotkey(open: () => void) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const typing = e.target instanceof HTMLElement && e.target.closest("input, textarea, select, [contenteditable]");
      if ((e.key === "k" && (e.metaKey || e.ctrlKey)) || (e.key === "/" && !typing)) {
        e.preventDefault();
        open();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);
}

/** Every word of the query appears somewhere in the text. */
const matches = (text: string, words: string[]) => words.every((w) => text.includes(w));

export function Palette({ onClose }: { onClose(): void }) {
  const navigate = useNavigate();
  const { setRole } = useSession();
  const { data: invoices } = useInvoices();
  const { data: buyers } = useBuyers(invoices);
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const list = useRef<HTMLUListElement>(null);

  const go = (to: string) => () => navigate(to);
  const nameOf = (address: string | null) =>
    address ? (buyers?.get(address)?.profile?.name ?? directory.name(address) ?? shortAddress(address)) : "";

  const items = useMemo<Item[]>(() => {
    const q = query.trim().toLowerCase();
    const words = q.split(/\s+/).filter(Boolean);
    const out: Item[] = [];

    if (HEX.test(q)) {
      const hex = q.replace(/^0x/, "");
      out.push({ id: "verify-hash", group: "Check", label: "Check this document hash against the contract", hint: `${hex.slice(0, 8)}…`, run: go(`/verify?h=${hex}`) });
    }

    // "20", "KL-20", "kl-0020" all mean invoice 20.
    const idMatch = /^(?:kl-?)?0*(\d{1,6})$/.exec(q);
    const byId = idMatch ? invoices?.find((i) => i.id === Number(idMatch[1])) : undefined;
    const invoiceItem = (i: Invoice): Item => ({
      id: `inv-${i.id}`,
      group: "Invoices",
      label: `${invoiceRef(i.id)} · ${nameOf(i.supplier)} → ${nameOf(i.buyer)}`,
      hint: `${formatAmount(i.faceValue, { decimals: 0 })} · ${statusLabel[i.status]}`,
      run: go(`/invoice/${i.id}`),
    });
    if (byId) out.push(invoiceItem(byId));

    const nav: Item[] = [
      { id: "verify", group: "Go to", label: "Verify a document", hint: "Has it been financed?", run: go("/verify") },
      { id: "activity", group: "Go to", label: "Activity", hint: "Every contract event", run: go("/activity") },
      { id: "buyers", group: "Go to", label: "Buyer records", hint: "Who pays on time", run: go("/buyers") },
      { id: "new", group: "Go to", label: "New invoice", hint: "Supplier", run: () => { setRole("supplier"); navigate("/supplier/new"); } },
      { id: "market", group: "Go to", label: "Confirmed invoices to fund", hint: "Funder", run: () => { setRole("funder"); navigate("/funder"); } },
      { id: "confirm", group: "Go to", label: "Invoices to confirm", hint: "Buyer", run: () => { setRole("buyer"); navigate("/buyer"); } },
      { id: "home", group: "Go to", label: "Start page", run: go("/") },
    ];
    const roleItems: Item[] = (["supplier", "buyer", "funder"] as Role[]).map((r) => ({
      id: `role-${r}`,
      group: "Role",
      label: `Act as ${r}`,
      run: () => {
        setRole(r);
        navigate(`/${r}`);
      },
    }));
    const chain: Item[] = [
      { id: "contract", group: "On-chain", label: "Open the Kola contract on stellar.expert", hint: shortAddress(config.kolaId), run: () => window.open(links.account(config.kolaId), "_blank", "noopener") },
      { id: "copy-id", group: "On-chain", label: "Copy the contract ID", hint: shortAddress(config.kolaId), run: () => void navigator.clipboard.writeText(config.kolaId) },
      { id: "wasm", group: "On-chain", label: "Copy the WASM hash", hint: `${config.wasmSha256.slice(0, 8)}…`, run: () => void navigator.clipboard.writeText(config.wasmSha256) },
    ];

    const fixed = [...nav, ...roleItems, ...chain].filter((i) => !words.length || matches(`${i.label} ${i.hint ?? ""} ${i.group}`.toLowerCase(), words));

    // Invoices whose parties, number, amount or status match every word.
    const found = (invoices ?? [])
      .filter((i) => i.id !== byId?.id)
      .filter((i) =>
        words.length > 0 &&
        !HEX.test(q) &&
        matches(
          [invoiceRef(i.id), nameOf(i.supplier), nameOf(i.buyer), nameOf(i.funder), i.supplier, i.buyer, i.funder ?? "", formatAmount(i.faceValue), i.status]
            .join(" ")
            .toLowerCase(),
          words,
        ),
      )
      .slice(0, 6)
      .map(invoiceItem);

    // Buyers by name or registration number, straight to their record.
    const buyerItems: Item[] = words.length && !HEX.test(q)
      ? [...(buyers ?? new Map()).entries()]
          .filter(([address, b]) => b.profile && matches(`${b.profile.name} ${b.profile.registrationId} ${address}`.toLowerCase(), words))
          .slice(0, 4)
          .map(([address, b]) => ({
            id: `buyer-${address}`,
            group: "Buyers" as const,
            label: `${b.profile!.name} · buyer record`,
            hint: b.record.repaidOnTime + b.record.repaidLate + b.record.defaulted ? `${b.record.repaidOnTime} on time` : "no repayments yet",
            run: go(`/buyers/${address}`),
          }))
      : [];

    // With no query, show the newest invoices after the commands.
    const recent = words.length ? [] : (invoices ?? []).slice(0, 4).map(invoiceItem);
    return [...out, ...buyerItems, ...found, ...fixed, ...recent];
    // nameOf and go are stable enough for a list rebuilt per keystroke.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query, invoices, buyers]);

  useEffect(() => {
    list.current?.querySelector(`[data-i="${active}"]`)?.scrollIntoView({ block: "nearest" });
  }, [active]);

  const choose = (item: Item | undefined) => {
    if (!item) return;
    onClose();
    item.run();
  };

  const onKey = (e: ReactKeyboardEvent) => {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setActive((a) => Math.min(items.length - 1, a + 1));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActive((a) => Math.max(0, a - 1));
    } else if (e.key === "Enter") {
      e.preventDefault();
      choose(items[active]);
    } else if (e.key === "Escape") {
      onClose();
    }
  };

  let last: string | null = null;
  return (
    <div className="palette-scrim" onMouseDown={onClose}>
      <div className="palette" role="dialog" aria-label="Command menu" onMouseDown={(e) => e.stopPropagation()} onKeyDown={onKey}>
        <input
          autoFocus
          className="palette-input"
          placeholder="Invoice number, company, amount, document hash…"
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setActive(0);
          }}
          role="combobox"
          aria-expanded
          aria-controls="palette-list"
          aria-activedescendant={items[active] ? `pi-${items[active].id}` : undefined}
        />
        <ul className="palette-list" id="palette-list" role="listbox" ref={list}>
          {items.length === 0 && <li className="palette-empty">Nothing matches. Try an invoice number like 20, or a company name.</li>}
          {items.map((item, i) => {
            const head = item.group !== last ? item.group : null;
            last = item.group;
            return (
              <li key={item.id} role="presentation">
                {head && <div className="palette-group">{head}</div>}
                <div
                  id={`pi-${item.id}`}
                  data-i={i}
                  role="option"
                  aria-selected={i === active}
                  className="palette-item"
                  onMouseMove={() => setActive(i)}
                  onClick={() => choose(item)}
                >
                  <span>{item.label}</span>
                  {item.hint && <span className="palette-hint">{item.hint}</span>}
                </div>
              </li>
            );
          })}
        </ul>
        <div className="palette-foot">
          <span><kbd>↑</kbd><kbd>↓</kbd> move</span>
          <span><kbd>↵</kbd> open</span>
          <span><kbd>esc</kbd> close</span>
          <span className="palette-src">Read from contract {shortAddress(config.kolaId)}</span>
        </div>
      </div>
    </div>
  );
}
