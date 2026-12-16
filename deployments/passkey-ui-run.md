# Passkey run through the app

Produced by `web/scripts/passkey-ui.mjs` against https://kola-brown.vercel.app on 2026-12-16. Chrome's WebAuthn virtual authenticator stood in for three phones. It creates real passkeys and returns real WebAuthn signatures, so every button below was pressed in the real UI and every action was signed by a passkey and checked on-chain.

| Party | Passkey account |
|---|---|
| Supplier | [`CDYIHPUXVHUEQXNODYZF2C5YLP2WKNZCPGHVSWHK4AAQO25O7VCLF7KR`](https://stellar.expert/explorer/testnet/contract/CDYIHPUXVHUEQXNODYZF2C5YLP2WKNZCPGHVSWHK4AAQO25O7VCLF7KR) |
| Buyer | [`CCVBVMCZ5Y432CRU65QEWYPVZYSP66RU36UESCOWUJGHVEYFAOMWJBKH`](https://stellar.expert/explorer/testnet/contract/CCVBVMCZ5Y432CRU65QEWYPVZYSP66RU36UESCOWUJGHVEYFAOMWJBKH) |
| Funder | [`CDEVRTCAH37SUFX5C5SWU2FZYGVKUS4FH76IFFLGHFMTTYDWRV4DOU6J`](https://stellar.expert/explorer/testnet/contract/CDEVRTCAH37SUFX5C5SWU2FZYGVKUS4FH76IFFLGHFMTTYDWRV4DOU6J) |

Invoice #20, repaid.

| Step | Transaction |
|---|---|
| Open supplier account from the landing page | [`3f128ccee90948fd…`](https://stellar.expert/explorer/testnet/tx/3f128ccee90948fd8b013b928c74b849c6a8dfa900f6e862a32cb9f20486221a) |
| Open funder account from the landing page | [`428a4fe2198c9179…`](https://stellar.expert/explorer/testnet/tx/428a4fe2198c91790c82ad015863c423b79930bc124d068a8dea1f262c7b92c5) |
| Open buyer account from the landing page | [`eda2d89a2b0916bc…`](https://stellar.expert/explorer/testnet/tx/eda2d89a2b0916bcf165ccab5b696d965df86f035035262307c4f60a8c7670b8) |
| Accept buyer registration | [`840897076f11326d…`](https://stellar.expert/explorer/testnet/tx/840897076f11326d81832d9180a07758969be4a2885dbed2bf3bd29ec6114150) |
| Issue invoice (800 KUSD) | [`cfbf5d15645c2da7…`](https://stellar.expert/explorer/testnet/tx/cfbf5d15645c2da7a33dc1a88162b6dee31f3f10affc3abf7db33f1c278e157e) |
| Confirm | [`62b42810e129a93b…`](https://stellar.expert/explorer/testnet/tx/62b42810e129a93bfd31a69039e81ceb6f27a27267150691c0602f56ae081260) |
| Fund | [`ff7b19865c6aa67d…`](https://stellar.expert/explorer/testnet/tx/ff7b19865c6aa67db9b2d562dd87733a79c3495ffbb26d1c4e73f5cf52f59c33) |
| Repay | [`b4fd6c1f61fafdca…`](https://stellar.expert/explorer/testnet/tx/b4fd6c1f61fafdca48a9223b1206cd70585e0f895a40fdedbe1947c889f0e2e3) |

Then a fourth browser, holding only a copy of the buyer's passkey (as if synced to a new phone) and nothing in storage, pressed *I already have one* and was signed in to [`CCVBVMCZ5Y432CRU65QEWYPVZYSP66RU36UESCOWUJGHVEYFAOMWJBKH`](https://stellar.expert/explorer/testnet/contract/CCVBVMCZ5Y432CRU65QEWYPVZYSP66RU36UESCOWUJGHVEYFAOMWJBKH): the public key was recovered from one signature and matched to the account on-chain.
