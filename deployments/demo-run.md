# Kola demo run, 2026-12-14 21:45 UTC

Produced by `make demo` ([scripts/demo.sh](../scripts/demo.sh)). This run used its own fresh contract instance, separate from the deployment in [testnet.json](testnet.json), so a default could happen within minutes (20-second grace period).

- Network: Stellar testnet
- Kola contract: [`CC3NVO7KD57KDSJANWYKEAAJVNOCGHZQ7DJNADEIQLKXRTXTJY6L5Q4J`](https://stellar.expert/explorer/testnet/contract/CC3NVO7KD57KDSJANWYKEAAJVNOCGHZQ7DJNADEIQLKXRTXTJY6L5Q4J)
- KUSD asset contract: [`CDTK3IGJ6PIUX3TFDGKSVHIBQRUI2T6GQYQINB4EIGFKLDFZNLEFSY3G`](https://stellar.expert/explorer/testnet/contract/CDTK3IGJ6PIUX3TFDGKSVHIBQRUI2T6GQYQINB4EIGFKLDFZNLEFSY3G)
- Buyer record at the end: `{"confirmed":2,"defaulted":1,"rejected":1,"repaid_late":1,"repaid_on_time":1,"volume_repaid":"148000000000"}`

| Step | Transaction |
|---|---|
| Deploy KUSD asset contract | [`acdc27d68f95e4ef…`](https://stellar.expert/explorer/testnet/tx/acdc27d68f95e4ef37fd8192786c0f39f251f4acd3c8775e291376f6b0042b1b) |
| Trustline: treasury | [`7b467b5d95ec8e46…`](https://stellar.expert/explorer/testnet/tx/7b467b5d95ec8e460d83f511dbfa1515555987a797f2deb4e1f7c01c840bc630) |
| Trustline: supplier | [`fe4c89a9559712c0…`](https://stellar.expert/explorer/testnet/tx/fe4c89a9559712c0e77d0abc6492e940aff870db9dcc55f65365d4110518885c) |
| Trustline: buyer | [`f96b30b8a5e3e1d2…`](https://stellar.expert/explorer/testnet/tx/f96b30b8a5e3e1d240f2addc5c1adece77f60025e204dbddceee627b9a614717) |
| Trustline: funder | [`02c5c54b228292af…`](https://stellar.expert/explorer/testnet/tx/02c5c54b228292afbb38e6b87543b316448082a2412541916d16eb30dd167008) |
| Mint 20,000 KUSD to buyer | [`9196f52698217dfa…`](https://stellar.expert/explorer/testnet/tx/9196f52698217dfa7a63fc1a6355d1536892b3bb14ae07ed0b82ccfd0cda6068) |
| Mint 20,000 KUSD to funder | [`ad55b21be5a6214c…`](https://stellar.expert/explorer/testnet/tx/ad55b21be5a6214c2609b9f4c4634873ebbf6e3fcd2688f9dbcce49a8ab4065d) |
| Deploy Kola | [`b790c2e681c98131…`](https://stellar.expert/explorer/testnet/tx/b790c2e681c981313b2941bcda70873b5c93ae7bcae274a91a5630b239a7f4bd) |
| Supplier registers INV-0142 | [`d2808429e464c902…`](https://stellar.expert/explorer/testnet/tx/d2808429e464c9023416b2eed6015e4c1e6c1218855c5654d16c6939caa04fe8) |
| Buyer confirms INV-0142 | [`e5d7b32dcd8fbb67…`](https://stellar.expert/explorer/testnet/tx/e5d7b32dcd8fbb6746f89cf3d30df6b4fc9ad41c855b246b0efa00a52e343200) |
| Funder buys INV-0142 at 97% | [`db517bfb7a4be18d…`](https://stellar.expert/explorer/testnet/tx/db517bfb7a4be18d6b7267521201a1032dd79d113c2bb49c0a225172425a2b1e) |
| Buyer repays INV-0142 | [`5b778d36f6934516…`](https://stellar.expert/explorer/testnet/tx/5b778d36f693451609b22ed460c1610ca93ee4e0e8e736ee829a9f5d2a632642) |
| Same document registered again | refused: `Error(Contract, #14)` |
| Supplier registers INV-0163 | [`84e0e97d8fd71102…`](https://stellar.expert/explorer/testnet/tx/84e0e97d8fd7110252474448fd10d112b744d0cfcdc850cd51a705a929df734c) |
| Funding before the buyer confirms | refused: `Error(Contract, #21)` |
| Stranger confirms in the buyer's place | refused: `Missing signing key for account GBGB6HPJXB2L7DQRF4SUYTRFI3NOH7NJZO22CAWIW6FY7FQNM33ZR2VJ` |
| Buyer rejects INV-0163 | [`cc8d8233d86ca65c…`](https://stellar.expert/explorer/testnet/tx/cc8d8233d86ca65cb35850f41477a7fd63633c00cd8ff6cce0f4e3e849e6e1f4) |
| Funding a rejected invoice | refused: `Error(Contract, #21)` |
| Supplier registers INV-0157 | [`f4af5a7d80d5df27…`](https://stellar.expert/explorer/testnet/tx/f4af5a7d80d5df27dc67ee913853959a616ee90afe30273d72a9439295f54335) |
| Buyer confirms INV-0157 | [`221b0e430e7dd375…`](https://stellar.expert/explorer/testnet/tx/221b0e430e7dd3755ca56c61b6d39c994042425b0606f9750da98aa81fd73c43) |
| Funder buys INV-0157 at 98% | [`ef004b9851fb04ac…`](https://stellar.expert/explorer/testnet/tx/ef004b9851fb04acf6387894608030be132b80b14d548c10b4ffd7c09277e54c) |
| Default before due date + grace | refused: `Error(Contract, #23)` |
| Anyone marks INV-0157 defaulted | [`1e962350f94884b7…`](https://stellar.expert/explorer/testnet/tx/1e962350f94884b7747c079334f4a435fcfb307ee449779a0a0a45fa5c498b25) |
| Buyer repays INV-0157 late | [`ce8586866e5b39e4…`](https://stellar.expert/explorer/testnet/tx/ce8586866e5b39e40915cf2fc9f501d9af145591b304eca1ad91e6c46c1683cb) |
