# Kola demo run, 2026-12-15 05:49 UTC

Produced by `make demo` ([scripts/demo.sh](../scripts/demo.sh)). This run used its own fresh contract instance, separate from the deployment in [testnet.json](testnet.json), so a default could happen within minutes (20-second grace period).

- Network: Stellar testnet
- Kola contract: [`CBDRB4BC2HRE4A2DOABNG54TNXN4I4OEQ7WPETF3GWSUD5GIIVCBFPVZ`](https://stellar.expert/explorer/testnet/contract/CBDRB4BC2HRE4A2DOABNG54TNXN4I4OEQ7WPETF3GWSUD5GIIVCBFPVZ)
- KUSD asset contract: [`CC64FTYK5FZSP5NMRJXQVX3IRMVMZT5GZB2AGPQBUKNRY3OETFFBPFZB`](https://stellar.expert/explorer/testnet/contract/CC64FTYK5FZSP5NMRJXQVX3IRMVMZT5GZB2AGPQBUKNRY3OETFFBPFZB)
- Buyer record at the end: `{"confirmed":2,"defaulted":1,"rejected":1,"repaid_late":1,"repaid_on_time":1,"volume_repaid":"148000000000"}`

| Step | Transaction |
|---|---|
| Deploy KUSD asset contract | [`38f5798bd9353716…`](https://stellar.expert/explorer/testnet/tx/38f5798bd9353716535e78e649ac5e128dde6b922b4d0d28ba13415c7b782675) |
| Trustline: treasury | [`cebc311c93f5def9…`](https://stellar.expert/explorer/testnet/tx/cebc311c93f5def9fb16fcb2da67d268d346f08e4c8d541d035218cd74d8731e) |
| Trustline: supplier | [`6bf1aaa9f4136ba8…`](https://stellar.expert/explorer/testnet/tx/6bf1aaa9f4136ba8f03f6509956916193ae78e7f3fa2b8252ceb290b7def5fcc) |
| Trustline: buyer | [`ea4e38a4d1d216f1…`](https://stellar.expert/explorer/testnet/tx/ea4e38a4d1d216f137fc6e8bc1b8e69934156358bc4f4076722e13b9a13ad4cc) |
| Trustline: funder | [`6fba85ebdcd1e9de…`](https://stellar.expert/explorer/testnet/tx/6fba85ebdcd1e9de7e76282f462313ff03f39c57d36518f6304314452d1df515) |
| Mint 20,000 KUSD to buyer | [`8914a608c61991fb…`](https://stellar.expert/explorer/testnet/tx/8914a608c61991fb51aafaa56a88eeedfa7380b22eaa4e2615375fc63760fc41) |
| Mint 20,000 KUSD to funder | [`055642ea95aec4f8…`](https://stellar.expert/explorer/testnet/tx/055642ea95aec4f859cdc0680168abdb5e398cf4004658aacfc590f603088b86) |
| Deploy Kola | [`ddff0ce89fb50cbc…`](https://stellar.expert/explorer/testnet/tx/ddff0ce89fb50cbc87336badb1fa6b7910e84f09da0041613bb9fa1e67ef9830) |
| Admin registers Mainland Foods Ltd | [`6b3b172f56608ae2…`](https://stellar.expert/explorer/testnet/tx/6b3b172f56608ae2f7c2931b310bbc8dcc9d863450bfaed90c497f0a67d4214d) |
| Buyer accepts, proving it holds the key | [`c61c60864fad7e8a…`](https://stellar.expert/explorer/testnet/tx/c61c60864fad7e8ac4651a4d06d5f34ec6e34961b51be1a09b4092967d7a8b8c) |
| Supplier registers INV-0142 | [`10d95c5edef51926…`](https://stellar.expert/explorer/testnet/tx/10d95c5edef519260a93ded94da73b4cd6bf2f888e9668f8656c08fc84c36636) |
| Buyer confirms INV-0142 | [`9faf90008c609840…`](https://stellar.expert/explorer/testnet/tx/9faf90008c6098403ae709e7cab0cecd8de4376ec52377b9d731ef6dd7767cc1) |
| Funder buys INV-0142 at 97% | [`2e26f765acf04675…`](https://stellar.expert/explorer/testnet/tx/2e26f765acf04675837db18a708f14179d1e3998f1f1374e64d8a7134cfc59ce) |
| Buyer repays INV-0142 | [`cbf174e00ab770f5…`](https://stellar.expert/explorer/testnet/tx/cbf174e00ab770f5c7b53cc83a3761f57ff91367b6cdc1418009a60d7e9da7a6) |
| Invoice naming a made-up buyer wallet | refused: `Error(Contract, #16)` |
| Same document registered again | refused: `Error(Contract, #14)` |
| Supplier registers INV-0163 | [`b29c55002228894c…`](https://stellar.expert/explorer/testnet/tx/b29c55002228894ccaa5284eb9431cac620cfbaab8dab4e06e085d4583713988) |
| Funding before the buyer confirms | refused: `Error(Contract, #21)` |
| Stranger confirms in the buyer's place | refused: `Missing signing key for account GCACOEQQZYXSHJVZCE23SSLSUXRTTQIOCMPGQ6QBVHHNOQYAEDXJTUXW` |
| Buyer rejects INV-0163 | [`c675d27e7376c264…`](https://stellar.expert/explorer/testnet/tx/c675d27e7376c264365401c657329bd7df045ab3b994e0d2461d5e364dead489) |
| Funding a rejected invoice | refused: `Error(Contract, #21)` |
| Supplier registers INV-0157 | [`612e125b754f7c8c…`](https://stellar.expert/explorer/testnet/tx/612e125b754f7c8c4a23c8025cae8d1f1f1519b01ed7946e42d62bfa171f06df) |
| Buyer confirms INV-0157 | [`fad2d582d33441f3…`](https://stellar.expert/explorer/testnet/tx/fad2d582d33441f37822c755e831c59ffb8213667cb45d4faa5ee8e6a7edc697) |
| Funder buys INV-0157 at 98% | [`fa4e8d25ae4b5ee8…`](https://stellar.expert/explorer/testnet/tx/fa4e8d25ae4b5ee83a5f4bb89575b6669a4c4131fc0e671e34ce9654af6c9d7f) |
| Default before due date + grace | refused: `Error(Contract, #23)` |
| Anyone marks INV-0157 defaulted | [`9f70a6432d43d142…`](https://stellar.expert/explorer/testnet/tx/9f70a6432d43d142c2daf1d8a4bce41c3c8368446cfdc62acfa1ac7d40f7acad) |
| Buyer repays INV-0157 late | [`043c396d29c6270a…`](https://stellar.expert/explorer/testnet/tx/043c396d29c6270aaacfb407d624ca8d4fe4e67f8450c488cf56010c7d02e691) |
