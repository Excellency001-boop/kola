//! Invariants under random use.
//!
//! The scenario tests in `test.rs` each check one path someone thought of.
//! These run thousands of random calls (create, confirm, reject, cancel,
//! fund, repay, mark defaulted, time passing) from several suppliers, buyers
//! and funders, against an independent model of the rules written here from
//! the specification, not from the contract's code. After every step:
//!
//! 1. the call succeeded exactly when the model says it should;
//! 2. the contract holds no funds;
//! 3. no money was created or destroyed;
//! 4. every invoice's status, every document lock and every buyer record
//!    match the model.

extern crate std;

use std::collections::BTreeMap;
use std::vec::Vec;

use soroban_sdk::{
    testutils::{Address as _, Ledger},
    token::{StellarAssetClient, TokenClient},
    Address, BytesN, Env, String,
};

use crate::{Kola, KolaClient, Status};

const DAY: u64 = 86_400;
const START: u64 = 1_800_000_000;
const FEE_BPS: i128 = 50;
const GRACE: u64 = 7 * DAY;
const DOCS: u8 = 10;
const SEEDS: u64 = 40;
const THREADS: u64 = 4;
const STEPS: usize = 80;

/// xorshift64: small, deterministic, and good enough to pick actions.
struct Rng(u64);
impl Rng {
    fn next(&mut self) -> u64 {
        self.0 ^= self.0 << 13;
        self.0 ^= self.0 >> 7;
        self.0 ^= self.0 << 17;
        self.0
    }
    fn below(&mut self, n: u64) -> u64 {
        self.next() % n
    }
    fn pick<'a, T>(&mut self, items: &'a [T]) -> &'a T {
        &items[self.below(items.len() as u64) as usize]
    }
}

#[derive(Clone, Copy, PartialEq, Debug)]
enum S {
    Issued,
    Confirmed,
    Funded,
    Repaid,
    Rejected,
    Cancelled,
    Defaulted,
}

#[derive(Clone)]
struct Inv {
    supplier: usize,
    buyer: usize,
    face: i128,
    ask: i128,
    due: u64,
    doc: u8,
    status: S,
    funder: Option<usize>,
}

#[derive(Default, Clone, PartialEq, Debug)]
struct Record {
    confirmed: u32,
    rejected: u32,
    on_time: u32,
    late: u32,
    defaulted: u32,
    volume: i128,
}

struct World<'a> {
    env: Env,
    kola: KolaClient<'a>,
    token: TokenClient<'a>,
    treasury: Address,
    suppliers: Vec<Address>,
    /// The last buyer is never registered, so invoices naming it must fail.
    buyers: Vec<Address>,
    funders: Vec<Address>,
    total: i128,
}

impl World<'_> {
    fn new() -> Self {
        let env = Env::default();
        env.mock_all_auths();
        env.ledger().set_timestamp(START);
        let gen = |n| (0..n).map(|_| Address::generate(&env)).collect::<Vec<_>>();
        let (suppliers, buyers, funders) = (gen(3), gen(3), gen(2));
        let admin = Address::generate(&env);
        let treasury = Address::generate(&env);

        let token_id = env
            .register_stellar_asset_contract_v2(Address::generate(&env))
            .address();
        let mint = StellarAssetClient::new(&env, &token_id);
        let mut total = 0;
        for who in buyers.iter().chain(funders.iter()) {
            let amount = 10_000_000_000 * 10_000_000; // ample for any sequence
            mint.mint(who, &amount);
            total += amount;
        }

        let kola_id = env.register(
            Kola,
            (
                admin,
                token_id.clone(),
                treasury.clone(),
                FEE_BPS as u32,
                GRACE,
            ),
        );
        let kola = KolaClient::new(&env, &kola_id);
        for b in &buyers[..2] {
            let t = |s| String::from_str(&env, s);
            kola.register_buyer(b, &t("Buyer Ltd"), &t("RC 1"), &t("NG"));
            kola.accept_registration(b);
        }
        World {
            token: TokenClient::new(&env, &token_id),
            env,
            kola,
            treasury,
            suppliers,
            buyers,
            funders,
            total,
        }
    }

    fn doc(&self, seed: u8) -> BytesN<32> {
        BytesN::from_array(&self.env, &[seed; 32])
    }

    fn now(&self) -> u64 {
        self.env.ledger().timestamp()
    }

    fn holders(&self) -> Vec<Address> {
        let mut all = self.suppliers.clone();
        all.extend(self.buyers.iter().cloned());
        all.extend(self.funders.iter().cloned());
        all.push(self.treasury.clone());
        all
    }
}

/// How many times each kind of call succeeded, so the test can show it is not passing vacuously.
#[derive(Default)]
struct Coverage {
    created: u32,
    confirmed: u32,
    rejected: u32,
    cancelled: u32,
    funded: u32,
    repaid_on_time: u32,
    repaid_late: u32,
    defaulted: u32,
    refused: u32,
}

impl Coverage {
    fn add(&mut self, other: &Coverage) {
        self.created += other.created;
        self.confirmed += other.confirmed;
        self.rejected += other.rejected;
        self.cancelled += other.cancelled;
        self.funded += other.funded;
        self.repaid_on_time += other.repaid_on_time;
        self.repaid_late += other.repaid_late;
        self.defaulted += other.defaulted;
        self.refused += other.refused;
    }
}

fn run(seed: u64, cov: &mut Coverage) {
    let w = World::new();
    let mut rng = Rng(seed.wrapping_mul(0x9E37_79B9_7F4A_7C15) | 1);
    let mut model: Vec<Inv> = Vec::new();
    let mut locks: BTreeMap<u8, u64> = BTreeMap::new();
    let mut records: Vec<Record> = std::vec![Record::default(); 3];
    let verified = |b: usize| b < 2;

    for step in 0..STEPS {
        let now = w.now();
        let ctx = |what: &str| std::format!("seed {seed}, step {step}: {what}");
        // Two thirds of steps move a live invoice along its natural path, so
        // funding and repayment are reached often. The rest are any action on
        // any id, including ones that don't exist, so refusals are exercised.
        let live: Vec<u64> = (1..=model.len() as u64)
            .filter(|&n| {
                matches!(
                    model[n as usize - 1].status,
                    S::Issued | S::Confirmed | S::Funded | S::Defaulted
                )
            })
            .collect();
        let (action, id) = if !live.is_empty() && rng.below(3) != 0 {
            let id = *rng.pick(&live);
            let roll = rng.below(10);
            let action = match model[id as usize - 1].status {
                S::Issued => [2, 2, 2, 2, 2, 2, 2, 3, 4, 0][roll as usize],
                S::Confirmed => [5, 5, 5, 5, 5, 5, 5, 5, 4, 7][roll as usize],
                S::Funded => [6, 6, 6, 6, 7, 7, 7, 7, 7, 6][roll as usize],
                _ => [6, 6, 6, 6, 6, 7, 7, 7, 7, 7][roll as usize],
            };
            (action, id)
        } else {
            let id = if model.is_empty() || rng.below(10) == 0 {
                model.len() as u64 + 1
            } else {
                rng.below(model.len() as u64) + 1
            };
            (rng.below(8), id)
        };
        let known = (id as usize) <= model.len();

        match action {
            0 | 1 => {
                let supplier = rng.below(3) as usize;
                let buyer = rng.below(3) as usize;
                // Uneven amounts, down to a single stroop, to exercise rounding.
                let face = 1 + rng.below(50_000 * 10_000_000) as i128;
                let ask = 9_000 + rng.below(1_001) as i128;
                let due = now + 1 + rng.below(10 * DAY);
                let doc = rng.below(DOCS as u64) as u8;
                let ok = verified(buyer) && !locks.contains_key(&doc);
                let r = w.kola.try_create_invoice(
                    &w.suppliers[supplier],
                    &w.buyers[buyer],
                    &face,
                    &(ask as u32),
                    &due,
                    &w.doc(doc),
                );
                assert_eq!(r.is_ok(), ok, "{}", ctx("create_invoice"));
                cov.refused += u32::from(!ok);
                if ok {
                    let new_id = model.len() as u64 + 1;
                    assert_eq!(r.unwrap().unwrap(), new_id, "{}", ctx("ids run from 1"));
                    locks.insert(doc, new_id);
                    cov.created += 1;
                    model.push(Inv {
                        supplier,
                        buyer,
                        face,
                        ask,
                        due,
                        doc,
                        status: S::Issued,
                        funder: None,
                    });
                }
            }
            2 => {
                let ok = known && {
                    let i = &model[id as usize - 1];
                    i.status == S::Issued && now < i.due
                };
                assert_eq!(w.kola.try_confirm(&id).is_ok(), ok, "{}", ctx("confirm"));
                if ok {
                    let i = &mut model[id as usize - 1];
                    i.status = S::Confirmed;
                    records[i.buyer].confirmed += 1;
                    cov.confirmed += 1;
                }
            }
            3 => {
                let ok = known && model[id as usize - 1].status == S::Issued;
                assert_eq!(w.kola.try_reject(&id).is_ok(), ok, "{}", ctx("reject"));
                if ok {
                    let i = &mut model[id as usize - 1];
                    i.status = S::Rejected;
                    records[i.buyer].rejected += 1;
                    locks.remove(&i.doc);
                    cov.rejected += 1;
                }
            }
            4 => {
                let ok = known && matches!(model[id as usize - 1].status, S::Issued | S::Confirmed);
                assert_eq!(w.kola.try_cancel(&id).is_ok(), ok, "{}", ctx("cancel"));
                if ok {
                    let i = &mut model[id as usize - 1];
                    i.status = S::Cancelled;
                    locks.remove(&i.doc);
                    cov.cancelled += 1;
                }
            }
            5 => {
                let funder = rng.below(2) as usize;
                let ok = known && {
                    let i = &model[id as usize - 1];
                    i.status == S::Confirmed && now < i.due
                };
                let (supplier_before, treasury_before, funder_before) = if known {
                    let i = &model[id as usize - 1];
                    (
                        w.token.balance(&w.suppliers[i.supplier]),
                        w.token.balance(&w.treasury),
                        w.token.balance(&w.funders[funder]),
                    )
                } else {
                    (0, 0, 0)
                };
                let r = w.kola.try_fund(&w.funders[funder], &id);
                assert_eq!(r.is_ok(), ok, "{}", ctx("fund"));
                if ok {
                    let i = &mut model[id as usize - 1];
                    let price = i.face * i.ask / 10_000;
                    let fee = i.face * FEE_BPS / 10_000;
                    assert_eq!(
                        w.token.balance(&w.funders[funder]),
                        funder_before - price,
                        "{}",
                        ctx("funder pays the price")
                    );
                    assert_eq!(
                        w.token.balance(&w.suppliers[i.supplier]),
                        supplier_before + price - fee,
                        "{}",
                        ctx("supplier gets price less fee")
                    );
                    assert_eq!(
                        w.token.balance(&w.treasury),
                        treasury_before + fee,
                        "{}",
                        ctx("treasury gets the fee")
                    );
                    i.status = S::Funded;
                    i.funder = Some(funder);
                    cov.funded += 1;
                }
            }
            6 => {
                let ok = known && matches!(model[id as usize - 1].status, S::Funded | S::Defaulted);
                let (payer, funder_before) = if ok {
                    let i = &model[id as usize - 1];
                    (
                        w.buyers[i.buyer].clone(),
                        w.token.balance(&w.funders[i.funder.unwrap()]),
                    )
                } else {
                    (w.buyers[0].clone(), 0)
                };
                assert_eq!(
                    w.kola.try_repay(&payer, &id).is_ok(),
                    ok,
                    "{}",
                    ctx("repay")
                );
                if ok {
                    let i = &mut model[id as usize - 1];
                    let funder = i.funder.unwrap();
                    assert_eq!(
                        w.token.balance(&w.funders[funder]),
                        funder_before + i.face,
                        "{}",
                        ctx("funder gets the face value")
                    );
                    let rec = &mut records[i.buyer];
                    if i.status == S::Funded && now <= i.due {
                        rec.on_time += 1;
                        cov.repaid_on_time += 1;
                    } else {
                        rec.late += 1;
                        cov.repaid_late += 1;
                    }
                    rec.volume += i.face;
                    i.status = S::Repaid;
                }
            }
            _ => {
                // Time passes, sometimes past due dates and grace periods.
                let jump = *rng.pick(&[0, DAY / 4, DAY, 3 * DAY, 9 * DAY, 9 * DAY]);
                w.env.ledger().set_timestamp(now + jump);
                // Then anyone tries to record a default.
                let now = w.now();
                let ok = known && {
                    let i = &model[id as usize - 1];
                    i.status == S::Funded && now > i.due + GRACE
                };
                assert_eq!(
                    w.kola.try_mark_defaulted(&id).is_ok(),
                    ok,
                    "{}",
                    ctx("mark_defaulted")
                );
                if ok {
                    let i = &mut model[id as usize - 1];
                    i.status = S::Defaulted;
                    records[i.buyer].defaulted += 1;
                    cov.defaulted += 1;
                }
            }
        }

        // The contract never holds funds, and money is neither made nor lost.
        assert_eq!(
            w.token.balance(&w.kola.address),
            0,
            "{}",
            ctx("contract balance")
        );
        let held: i128 = w.holders().iter().map(|a| w.token.balance(a)).sum();
        assert_eq!(held, w.total, "{}", ctx("money conserved"));

        // Storage matches the model.
        assert_eq!(
            w.kola.invoice_count(),
            model.len() as u64,
            "{}",
            ctx("invoice count")
        );
        for (n, m) in model.iter().enumerate() {
            let on_chain = w.kola.invoice(&(n as u64 + 1));
            let status = match on_chain.status {
                Status::Issued => S::Issued,
                Status::Confirmed => S::Confirmed,
                Status::Funded => S::Funded,
                Status::Repaid => S::Repaid,
                Status::Rejected => S::Rejected,
                Status::Cancelled => S::Cancelled,
                Status::Defaulted => S::Defaulted,
            };
            assert_eq!(status, m.status, "{}", ctx("invoice status"));
            assert_eq!(
                on_chain.funder,
                m.funder.map(|f| w.funders[f].clone()),
                "{}",
                ctx("funder")
            );
        }
        for doc in 0..DOCS {
            assert_eq!(
                w.kola.invoice_for_doc(&w.doc(doc)),
                locks.get(&doc).copied(),
                "{}",
                ctx("document lock")
            );
        }
        for (b, rec) in records.iter().enumerate() {
            let r = w.kola.buyer_record(&w.buyers[b]);
            let got = Record {
                confirmed: r.confirmed,
                rejected: r.rejected,
                on_time: r.repaid_on_time,
                late: r.repaid_late,
                defaulted: r.defaulted,
                volume: r.volume_repaid,
            };
            assert_eq!(&got, rec, "{}", ctx("buyer record"));
        }
    }
}

#[test]
fn invariants_hold_under_random_use() {
    let mut cov = Coverage::default();
    // Each seed has its own environment, so the walks can run side by side.
    std::thread::scope(|s| {
        let workers: Vec<_> = (0..THREADS)
            .map(|t| {
                s.spawn(move || {
                    let mut cov = Coverage::default();
                    for seed in (1..=SEEDS).filter(|n| n % THREADS == t) {
                        run(seed, &mut cov);
                    }
                    cov
                })
            })
            .collect();
        for w in workers {
            match w.join() {
                Ok(c) => cov.add(&c),
                Err(e) => std::panic::resume_unwind(e),
            }
        }
    });
    std::println!(
        "created {}, confirmed {}, rejected {}, cancelled {}, funded {}, repaid on time {}, repaid late {}, defaulted {}, refused creates {}",
        cov.created, cov.confirmed, cov.rejected, cov.cancelled, cov.funded, cov.repaid_on_time, cov.repaid_late, cov.defaulted, cov.refused
    );
    // Every path must actually have been taken, many times.
    for (what, n) in [
        ("created", cov.created),
        ("confirmed", cov.confirmed),
        ("rejected", cov.rejected),
        ("cancelled", cov.cancelled),
        ("funded", cov.funded),
        ("repaid on time", cov.repaid_on_time),
        ("repaid late", cov.repaid_late),
        ("defaulted", cov.defaulted),
        ("refused creates", cov.refused),
    ] {
        assert!(
            n >= 20,
            "only {n} {what}: the random walk barely reaches this path"
        );
    }
}
