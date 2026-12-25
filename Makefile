.PHONY: build test fmt lint check demo web-install web-dev web-check seed passkey-e2e lifetimes history

build:
	stellar contract build

test:
	cargo test

fmt:
	cargo fmt --all

lint:
	cargo fmt --all -- --check
	cargo clippy --all-targets -- -D warnings

check: lint test build

# Full lifecycle on testnet with fresh accounts; prints every tx hash.
demo: build
	./scripts/demo.sh

# ----- web app ---------------------------------------------------------------

# The one command for judges: installs the web app once, then serves it on the live testnet contract.
run:
	cd web && ( [ -d node_modules ] || npm ci ) && npm run dev

web-install:
	cd web && npm ci

web-dev:
	cd web && npm run dev

web-check:
	cd web && npm run lint && npm run typecheck && npm test && npm run build

# Days left before each testnet entry the live app needs is archived; read-only.
lifetimes:
	cd web && node scripts/lifetimes.mjs

# Archives contract events for the app; the RPC only keeps about a week of them.
history:
	cd web && node scripts/history.mjs

# Seeds the public testnet contract with the demo book (needs the kola-* keys).
seed:
	./scripts/seed-testnet.sh

# Passkey accounts through the whole lifecycle on testnet (needs `make web-dev` running).
passkey-e2e:
	cd web && node scripts/passkey-e2e.ts
