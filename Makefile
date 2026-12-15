.PHONY: build test fmt lint check demo web-install web-dev web-check seed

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

web-install:
	cd web && npm ci

web-dev:
	cd web && npm run dev

web-check:
	cd web && npm run lint && npm run typecheck && npm test && npm run build

# Seeds the public testnet contract with the demo book (needs the kola-* keys).
seed:
	./scripts/seed-testnet.sh
