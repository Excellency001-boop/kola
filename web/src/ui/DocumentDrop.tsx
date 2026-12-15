import { useState, type DragEvent } from "react";
import { sha256, toHex } from "../lib/address";

export interface HashedFile {
  name: string;
  size: number;
  hash: Uint8Array;
  hex: string;
}

/**
 * Hashes a file in the browser. The file itself never leaves the device;
 * only its SHA-256 goes on-chain.
 */
export function DocumentDrop({ value, onChange, compact, prompt }: {
  value: HashedFile | null;
  onChange(file: HashedFile | null): void;
  compact?: boolean;
  prompt?: string;
}) {
  const [over, setOver] = useState(false);
  const read = async (file: File | undefined) => {
    if (!file) return;
    const hash = await sha256(await file.arrayBuffer());
    onChange({ name: file.name, size: file.size, hash, hex: toHex(hash) });
  };
  const drop = (e: DragEvent) => {
    e.preventDefault();
    setOver(false);
    void read(e.dataTransfer.files[0]);
  };
  return (
    <label
      className={`drop ${over ? "over" : ""} ${value && !compact ? "has" : ""}`}
      onDragOver={(e) => {
        e.preventDefault();
        setOver(true);
      }}
      onDragLeave={() => setOver(false)}
      onDrop={drop}
    >
      <input type="file" onChange={(e) => void read(e.target.files?.[0])} />
      {value && !compact ? (
        <div style={{ display: "flex", justifyContent: "space-between", gap: 12 }}>
          <div style={{ minWidth: 0 }}>
            <div style={{ fontWeight: 500, overflow: "hidden", textOverflow: "ellipsis" }}>{value.name}</div>
            <div className="mono muted" style={{ wordBreak: "break-all" }}>sha256 {value.hex}</div>
          </div>
          <button
            type="button"
            className="btn ghost sm"
            onClick={(e) => {
              e.preventDefault();
              onChange(null);
            }}
          >
            Remove
          </button>
        </div>
      ) : (
        <span className={compact ? "" : "muted"}>
          {prompt ?? "Drop the invoice PDF here, or click to choose. It is hashed in your browser and never uploaded."}
        </span>
      )}
    </label>
  );
}
