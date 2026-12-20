#!/usr/bin/env bash
#
# Gives the public testnet contract a buyer with a mixed repayment record, so
# the credit record shows late payment and default as well as on-time payment.
#
# Harbour Cement Ltd is a fictional demo company. Its invoices are due 25
# minutes after issue (real terms are 30 to 90 days) so that a late payment
# can happen within the hackathon; each document in demo/invoices/ says so.
#
#   scripts/seed-credit.sh setup        create, fund and onboard the buyer
#   scripts/seed-credit.sh run          five invoices: two repaid on time,
#                                       two repaid late, one left unpaid
#   scripts/seed-credit.sh open         one more invoice on normal terms (net
#                                       60), confirmed and left for funders
#   scripts/seed-credit.sh default ID   record the unpaid one as defaulted,
#                                       once its 7-day grace period has passed
#
# Uses the kola-* identities in your local stellar key store (not in the repo)
# and appends every transaction to deployments/testnet-credit-seed.md.

set -euo pipefail
export STELLAR_NETWORK=testnet

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
KOLA="$(sed -n 's/.*"contract_id": "\(C[A-Z0-9]*\)".*/\1/p' "$ROOT/deployments/testnet.json" | head -1)"
TOKEN="$(sed -n 's/.*"contract_id": "\(C[A-Z0-9]*\)".*/\1/p' "$ROOT/deployments/testnet.json" | sed -n 2p)"
INVOICES="$ROOT/demo/invoices"
OUT="$ROOT/deployments/testnet-credit-seed.md"
UNIT=10000000
BUYER_KEY=kola-buyer-harbour
TERM=$((25 * 60))

sha256() { if command -v sha256sum >/dev/null; then sha256sum "$1" | cut -d' ' -f1; else shasum -a 256 "$1" | cut -d' ' -f1; fi; }
addr() { stellar keys address "$1"; }

if [ ! -f "$OUT" ]; then
  {
    echo "# A buyer with a mixed record"
    echo
    echo "Created by \`scripts/seed-credit.sh\` against \`$KOLA\`. Harbour Cement Ltd is a fictional demo company."
    echo "Its invoices are due 25 minutes after issue, so that late payment and default can be shown during the hackathon;"
    echo "real terms are 30 to 90 days. Each document is in \`demo/invoices/\` (INV-2026-0201 to 0205)."
    echo
    echo "| When (UTC) | Step | Signed by | Transaction |"
    echo "|---|---|---|---|"
  } >"$OUT"
fi

# Runs a call as $1 and records its hash; prints the call's return value.
# For Kola calls, $3 onward are the function and its arguments.
record() {
  local who="$1" label="$2"; shift 2
  local log value hash
  log="$(mktemp)"
  if ! value="$(STELLAR_ACCOUNT="$who" stellar "$@" 2>"$log")"; then cat "$log" >&2; rm -f "$log"; return 1; fi
  # Contract calls log an explorer link; classic transactions log the bare hash.
  hash="$(grep -oE 'tx/[0-9a-f]{64}' "$log" | head -1 | cut -d/ -f2 || true)"
  [ -n "$hash" ] || hash="$(grep -oE '\b[0-9a-f]{64}\b' "$log" | head -1 || true)"
  rm -f "$log"
  printf '| %s | %s | `%s` | [%s…](https://stellar.expert/explorer/testnet/tx/%s) |\n' \
    "$(date -u '+%Y-%m-%d %H:%M')" "$label" "$who" "${hash:0:10}" "$hash" >>"$OUT"
  printf '  %-48s %s\n' "$label" "${hash:0:16}…" >&2
  echo "$value"
}
kola() { local who="$1" label="$2"; shift 2; record "$who" "$label" contract invoke --id "$KOLA" -- "$@"; }

setup() {
  stellar keys address "$BUYER_KEY" >/dev/null 2>&1 || stellar keys generate "$BUYER_KEY" --fund >/dev/null
  local buyer asset
  buyer="$(addr "$BUYER_KEY")"
  asset="KUSD:$(addr kola-issuer)"
  echo "Buyer $buyer" >&2
  record "$BUYER_KEY" "Trustline to KUSD" tx new change-trust --line "$asset" >/dev/null
  record kola-issuer "Send 50,000 test KUSD to the buyer" contract invoke --id "$TOKEN" -- \
    mint --to "$buyer" --amount $((50000 * UNIT)) >/dev/null
  kola kola-admin "Admin registers Harbour Cement Ltd" register_buyer --buyer "$buyer" \
    --name "Harbour Cement Ltd" --registration_id "RC 0000001 (demo)" --country NG >/dev/null
  kola "$BUYER_KEY" "Buyer accepts, from its own key" accept_registration --buyer "$buyer" >/dev/null
}

# issue <number> <face in dollars> <ask bps> <due unix time>: prints the id.
issue() {
  kola kola-supplier "Issue INV-2026-$1 (\$$2, ${5:-due 25 min after issue})" create_invoice \
    --supplier "$(addr kola-supplier)" --buyer "$(addr "$BUYER_KEY")" --face_value $(($2 * UNIT)) \
    --ask_bps "$3" --due_date "$4" --doc_hash "$(sha256 "$INVOICES/INV-2026-$1.txt")" | tr -d '"'
}

run() {
  local buyer funder due n num face ask id ids=""
  buyer="$(addr "$BUYER_KEY")"; funder="$(addr kola-funder)"
  due=$(($(date +%s) + TERM))
  for n in 0201:3200:9800 0202:6000:9600 0203:4400:9600 0204:5000:9500 0205:2800:9800; do
    IFS=: read -r num face ask <<<"$n"
    id="$(issue "$num" "$face" "$ask" "$due")"
    kola "$BUYER_KEY" "Confirm #$id" confirm --id "$id" >/dev/null
    kola kola-funder "Fund #$id" fund --funder "$funder" --id "$id" >/dev/null
    ids="$ids $id"
  done
  # In issue order: 0201 0202 0203 0204 0205.
  set -- $ids
  local on_time_a="$1" late_a="$2" late_b="$3" unpaid="$4" on_time_b="$5"
  for id in "$on_time_a" "$on_time_b"; do
    kola "$BUYER_KEY" "Repay #$id on time" repay --payer "$buyer" --id "$id" >/dev/null
  done
  local wait=$((due - $(date +%s) + 90))
  echo "Waiting ${wait}s until the due date has passed…" >&2
  sleep "$wait"
  for id in "$late_a" "$late_b"; do
    kola "$BUYER_KEY" "Repay #$id late" repay --payer "$buyer" --id "$id" >/dev/null
  done
  echo "#$unpaid is funded and unpaid. After its grace period: scripts/seed-credit.sh default $unpaid" >&2
  echo "| | #$unpaid (INV-2026-0204) left unpaid: it can be marked defaulted 7 days after its due date | | |" >>"$OUT"
}

# A confirmed invoice on normal terms for the funder market. Its ask (93%) is a
# deeper discount than the 96.5 to 98% asked of Mainland Foods, which has paid
# on time every time: the supplier prices in the weaker record.
open_invoice() {
  local id
  id="$(issue 0206 8000 9300 $(($(date +%s) + 60 * 86400)) "net 60")"
  kola "$BUYER_KEY" "Confirm #$id (net 60, left for funders)" confirm --id "$id" >/dev/null
}

case "${1:-}" in
  setup) setup ;;
  run) run ;;
  open) open_invoice ;;
  default) kola kola-funder "Mark #$2 defaulted (grace period over)" mark_defaulted --id "$2" >/dev/null ;;
  *) sed -n '9,15p' "$0" >&2; exit 2 ;;
esac
