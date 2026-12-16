# Why Kola, and for whom

Every figure here links to its source. Where a figure is commonly quoted but we couldn't trace it to a primary source, it isn't used.

## The problem: suppliers finance their customers

A small company that supplies a large one delivers first and is paid later, often 60 to 120 days later. In that gap it has paid for materials, staff and transport. The invoice it holds is an asset, but in most African markets it can't turn that asset into cash.

- Africa's SME financing gap is put at about **US$300 billion a year** by Afreximbank ([Ahram Online, Nov 2026](https://english.ahram.org.eg/News/583202.aspx); [GTR, Dec 2025](https://www.gtreview.com/news/africa/factoring-volumes-must-reach-e240bn-to-close-sme-financing-gap-afreximbank-says/)).
- Factoring, the product built for exactly this, reached about **€50 billion** across Africa in 2024. Afreximbank says it needs to reach **€240 billion, about 10% of GDP** ([GTR](https://www.gtreview.com/news/africa/factoring-volumes-must-reach-e240bn-to-close-sme-financing-gap-afreximbank-says/); [Nairametrics](https://nairametrics.com/2025/12/10/africa-must-scale-factoring-volumes-to-e240-billion-to-boost-smes-afreximbank/)).
- In 2023 Africa was roughly **1.3% of world factoring volume**, and South Africa alone is more than 80% of Africa's share ([Trade Finance Global, on the FCI Annual Review](https://tradefinanceglobal.com/posts/tldr-fci-annual-report-highlights-stable-growth-tech-innovation-2023/amp)). For a supplier in Lagos, Accra or Nairobi, the product barely exists.

## Why ordinary factoring doesn't reach them

A factor buying a small company's invoice has two questions it can't answer cheaply: is this invoice real, and will the buyer pay? So it prices the risk of the small company, demands collateral, or says no.

**Reverse factoring** changes who carries the risk. The large buyer confirms the invoice, so the financing is priced on the buyer's credit and the supplier needs no collateral ([Center for Global Development, 2026](https://www.cgdev.org/node/3136552), a study of suppliers to public health systems in Kenya and Cameroon). It's a proven model: Mexico's development bank Nafin ran it at national scale through an electronic platform ([World Bank working paper](https://openknowledge.worldbank.org/bitstreams/87e35f41-2ac8-5566-916b-1e7549b807a5/download)), and it is the core of IFC's [Global Supply Chain Finance programme](https://ifc.org/en/what-we-do/sector-expertise/trade-and-supply-chain-finance/global-supply-chain-finance).

What holds it back in emerging markets is not the idea. The World Bank names the obstacle as the platform itself: lenders lack "financial infrastructure, technological capacity, resources and awareness" to run these programmes ([World Bank blog](https://blogs.worldbank.org/en/psd/supply-chain-financing-effective-way-development-banks-support-small-entrepreneurs)). Each programme today is a bank-run system for one buyer, with one bank as the only funder.

## What Kola changes

Kola is that platform as a public contract.

| Usual problem | In a bank-run programme | On Kola |
|---|---|---|
| Is the invoice real? | The bank trusts the buyer's ERP feed | The named buyer confirms from its own key; the document hash is locked so it can't be financed twice |
| Who can fund? | The one bank that built the programme | Any funder with stablecoins, competing on the supplier's ask |
| Does the buyer pay on time? | Private to the bank | A public record, written by the contract on every repayment and default |
| Setup cost | An integration project per buyer | A buyer registers once; its suppliers start the same day |
| Settlement | Bank transfer, days | Seconds, in USD stablecoins, with no one holding the money in between |

## Why each side says yes

- **The supplier** gets paid now, at a price set by the buyer's credit rather than its own, without collateral. It sets its own ask.
- **The buyer** keeps its payment terms and its suppliers stay solvent. Every on-time repayment goes on a public record that funders can price, which is the buyer's own case for its suppliers being funded cheaply. Confirming costs it one signature.
- **The funder** buys a short, buyer-acknowledged claim with a verifiable repayment history behind it, and sees the yield before it pays.

## Why Stellar

- **USD stablecoins that are already used for payments.** USDC is issued natively on Stellar ([Circle](https://www.circle.com/blog/moneygram-stellar-usdc-global-cross-border-payments)).
- **A path to local cash.** MoneyGram's cash-in and cash-out for USDC runs on Stellar, and its roll-out included Kenya ([Cointelegraph](https://cointelegraph.com/news/moneygram-s-usdc-transfer-service-launches-in-several-countries); [Stellar](https://stellar.org/blog/foundation-news/three-years-with-moneygram)). Suppliers need to end up with naira, cedis or shillings; that rail has to exist.
- **Fees that don't eat a small invoice.** Funding an invoice on testnet costs about 0.028 XLM in network fees, and confirming or repaying less. That's a rounding error even on a 500-dollar invoice.
- **Rules in code.** Soroban lets the guards (verified buyers, buyer confirmation, one document per invoice, no custody) be enforced rather than promised.

## How Kola earns

A protocol fee on each funded invoice, taken from the funder's payment, capped at 5% in the contract and set at **0.5% of face value** on the testnet deployment (`fee_bps = 50`, readable from the contract's `config`). On a 10,000 invoice that is 50. The fee is only charged when a supplier is actually paid.

## How it would launch

Reverse factoring programmes start from one buyer, because the buyer brings its suppliers. The plan is the same:

1. **One anchor buyer.** A mid-size manufacturer or distributor with 50 to 200 regular suppliers and terms of 60 days or more, in one country, starting with Nigeria.
2. **Its suppliers onboard through it.** They already invoice it; Kola gives them a way to get paid early on those same invoices.
3. **Funders follow the record.** The first programme can be funded by a single partner. As the buyer's on-chain record builds up, other funders can price it without a relationship.

## What is not solved yet

Kola's contract proves the buyer acknowledged the debt. These are open, and a real launch depends on them:

- **Company checks (KYB).** The admin vouches that a buyer is who it says it is. That is off-chain diligence against a company registry, as in any factoring programme.
- **Legal standing of the claim.** Nigeria's [Secured Transactions in Movable Assets Act 2017](https://leap.unep.org/en/countries/ng/national-legislation/secured-transactions-movable-assets-act-2017) created a [National Collateral Registry](https://www.cbn.gov.ng/DFD/ncr.html) for security interests in movable assets. How a Kola receivable maps onto it needs legal advice.
- **Currency.** Invoices in Nigeria are often in naira while Kola settles in dollars. A live version needs invoices denominated in USD, or a naira stablecoin, or an FX step through an anchor.
- **Regulation.** Running this with real money needs the relevant licences in each market.
- **Buyer default.** The record makes defaults visible and permanent. It doesn't recover the money.

## The demo companies

Adeyemi Packaging, Mainland Foods and Iroko Capital in the demo are **fictional**. They stand for the pattern above: a packaging supplier waiting 60 days for a food manufacturer to pay, and a funder buying that wait.
