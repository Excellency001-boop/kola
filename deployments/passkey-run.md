# Passkey run on testnet

Produced by `web/scripts/passkey-e2e.ts` on 2026-12-16. Every party is a passkey account (contracts/passkey-account): no XLM, no seed phrase, no wallet. The relay submitted each call and paid its fee; each call was authorised by that party's passkey signature, checked on-chain.

| Party | Passkey account |
|---|---|
| Supplier | [`CCOLBUPT6B3DVPCS32EYZLMA6BJXIXHIHV5JDL3AYVWJMX3HHEXQDJ4L`](https://stellar.expert/explorer/testnet/contract/CCOLBUPT6B3DVPCS32EYZLMA6BJXIXHIHV5JDL3AYVWJMX3HHEXQDJ4L) |
| Buyer | [`CBCM4PGBLZNOIXY44ZH7Y3XGKRUJ3FJ4363Y25VNF3QDPPNCXYW5XQRA`](https://stellar.expert/explorer/testnet/contract/CBCM4PGBLZNOIXY44ZH7Y3XGKRUJ3FJ4363Y25VNF3QDPPNCXYW5XQRA) |
| Funder | [`CDXRK26ZOK6D5KQAICUYSJRTQQMFTMZXX4CE6FTDVB7AHN2WTEUJPFE6`](https://stellar.expert/explorer/testnet/contract/CDXRK26ZOK6D5KQAICUYSJRTQQMFTMZXX4CE6FTDVB7AHN2WTEUJPFE6) |

Invoice: #10 on Kola `CDC3372SOEBIGCDTQVZIW3LYAA4UV4GZVH3UWOZGWV5P4TW5LWP7XYS7`, final status **Repaid**.

| Step | Signed by | Transaction |
|---|---|---|
| Create passkey account | Supplier | [`afd889cc50c7f9bd…`](https://stellar.expert/explorer/testnet/tx/afd889cc50c7f9bd7b26567e34365510c24fe51728f04b23b46924f1fd36533a) |
| Create passkey account | Buyer | [`2faffc5adc5c190d…`](https://stellar.expert/explorer/testnet/tx/2faffc5adc5c190d64f9a8a104e2b11d19e1ff3d3402788ca47317dbbc933322) |
| Create passkey account | Funder | [`bc4a553ecff1de91…`](https://stellar.expert/explorer/testnet/tx/bc4a553ecff1de910418e08593f0f254111c8a9e15106f3e60b9fcb2cd5fcd26) |
| Register buyer (admin, sandbox desk) | Kola admin | [`bbcf4c3dae00ba10…`](https://stellar.expert/explorer/testnet/tx/bbcf4c3dae00ba1099e92d340d4b1e74c68d84c16faf072cac6b2eb1d0804ab9) |
| Accept registration | Buyer | [`b394bcaddb3e834c…`](https://stellar.expert/explorer/testnet/tx/b394bcaddb3e834c95c1910fe01a7f16cc940ce4a78a09aff2192ef376a4f444) |
| Issue invoice (1,200 KUSD, 97.5%) | Supplier | [`e83f2e13d12f0988…`](https://stellar.expert/explorer/testnet/tx/e83f2e13d12f098807e1cec6258551c3153f76b450d3d58555580868b0a2731c) |
| Confirm invoice | Buyer | [`fe652df6ebc61ebe…`](https://stellar.expert/explorer/testnet/tx/fe652df6ebc61ebe0e026dc0f73b5b3a5315a512a0333845b63374bb5a803dc3) |
| Send test KUSD (issuer) | Funder | [`713c0b08fe338251…`](https://stellar.expert/explorer/testnet/tx/713c0b08fe3382510726f138639c1fa707dc591ded714a2c484d63b7465d463c) |
| Send test KUSD (issuer) | Buyer | [`5ed82620247a47e6…`](https://stellar.expert/explorer/testnet/tx/5ed82620247a47e656ec60c4ec354092ca67eb881351530e9110fa566de429e2) |
| Fund invoice | Funder | [`4f392d7fd33c7c15…`](https://stellar.expert/explorer/testnet/tx/4f392d7fd33c7c15b77fd09d04a81d6f1fa478c7742319b784d22a1e369600a0) |
| Repay invoice | Buyer | [`f81e3b933b6efea2…`](https://stellar.expert/explorer/testnet/tx/f81e3b933b6efea2571f1cded1f413bece4a706c327f99d81051d2a5eeadb1ee) |
| Issue a second invoice | Supplier | [`6f58416e5fa8c433…`](https://stellar.expert/explorer/testnet/tx/6f58416e5fa8c4333e3d6f30d85a55593d0251fe17d097572be7677d72df1cd1) |
| Reject the second invoice | Buyer | [`c4b00619acbc2e33…`](https://stellar.expert/explorer/testnet/tx/c4b00619acbc2e330ae0561916ea002fd90b5cb692ed6d3ae4d155ff7f62a7ab) |

Refused, as they should be:

| Attempt | Answer |
|---|---|
| Another passkey signs as the buyer to confirm | /api/relay: HostError: Error(Auth, InvalidAction) |
| Relay asked to move the funder's KUSD directly | /api/relay: Only calls to the Kola contract are relayed. |

Run it again with `cd web && node scripts/passkey-e2e.ts` (against `npm run dev`) to get your own hashes.
