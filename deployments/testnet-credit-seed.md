# A buyer with a mixed record

Created by `scripts/seed-credit.sh` against `CDC3372SOEBIGCDTQVZIW3LYAA4UV4GZVH3UWOZGWV5P4TW5LWP7XYS7`. Harbour Cement Ltd is a fictional demo company.
Its invoices are due 25 minutes after issue, so that late payment and default can be shown during the hackathon;
real terms are 30 to 90 days. Each document is in `demo/invoices/` (INV-2026-0201 to 0206; 0206 is on normal net-60 terms).

| When (UTC) | Step | Signed by | Transaction |
|---|---|---|---|
| 2026-12-20 04:47 | Trustline to KUSD | `kola-buyer-harbour` | [6d635cb676…](https://stellar.expert/explorer/testnet/tx/6d635cb676bb0e43e765344e390a9af7b33dac07f3d91b92bba2b63e9cf6bc25) |
| 2026-12-20 04:47 | Send 50,000 test KUSD to the buyer | `kola-issuer` | [1e5315f5ae…](https://stellar.expert/explorer/testnet/tx/1e5315f5aebba923b319fa91fbc4c9fbe96908cfe6b17b582c486c2f9e1478d3) |
| 2026-12-20 04:48 | Admin registers Harbour Cement Ltd | `kola-admin` | [b6a98d2c9d…](https://stellar.expert/explorer/testnet/tx/b6a98d2c9dc12f5aeeaba18adafc9766e19441027c5079335bd8cdc686692910) |
| 2026-12-20 04:48 | Buyer accepts, from its own key | `kola-buyer-harbour` | [5ada77322e…](https://stellar.expert/explorer/testnet/tx/5ada77322e86dae1d740be633889a52122c246dde6604359ed844818d355cc75) |
| 2026-12-20 04:48 | Issue INV-2026-0201 ($3200, due 25 min after issue) | `kola-supplier` | [53ca201c63…](https://stellar.expert/explorer/testnet/tx/53ca201c63c82b1da2e7df718f012d7a4346bc3a2e97ce0025812690ba81f249) |
| 2026-12-20 04:48 | Confirm #23 | `kola-buyer-harbour` | [0bc21c14f0…](https://stellar.expert/explorer/testnet/tx/0bc21c14f09cd6aea0c54e707f98ba6e8fadad210d9833dd1d52e06453303338) |
| 2026-12-20 04:48 | Fund #23 | `kola-funder` | [8ed302ed16…](https://stellar.expert/explorer/testnet/tx/8ed302ed162ea497d6a85923ecfdb0eafc71155a29a42a518911f1ed2b588b81) |
| 2026-12-20 04:48 | Issue INV-2026-0202 ($6000, due 25 min after issue) | `kola-supplier` | [853894532a…](https://stellar.expert/explorer/testnet/tx/853894532a9487bb36a6594db2cf946d3a46ef9d369d1fbfa404e1466ce646c9) |
| 2026-12-20 04:49 | Confirm #24 | `kola-buyer-harbour` | [941b89edca…](https://stellar.expert/explorer/testnet/tx/941b89edca7f5214885e46f0189d8bc1b3907aa5bd9f078f9d46ce25bde963bc) |
| 2026-12-20 04:49 | Fund #24 | `kola-funder` | [028fe889f6…](https://stellar.expert/explorer/testnet/tx/028fe889f6439ee22f09c1766c2ae51eda7e95d27e7fd039a6a720e67d11f2b6) |
| 2026-12-20 04:49 | Issue INV-2026-0203 ($4400, due 25 min after issue) | `kola-supplier` | [e47945c54b…](https://stellar.expert/explorer/testnet/tx/e47945c54bbe9ded0b0f3cc26141ec3a506e284f3a85c7e3f0a7bb969b017326) |
| 2026-12-20 04:49 | Confirm #25 | `kola-buyer-harbour` | [c48fa41467…](https://stellar.expert/explorer/testnet/tx/c48fa41467deb326c25235fcf968c101ceb560bce06cd306f9bfd589462d4724) |
| 2026-12-20 04:49 | Fund #25 | `kola-funder` | [d16e5ad393…](https://stellar.expert/explorer/testnet/tx/d16e5ad393212493d3bd60a53eef43f94def794494a64267f0b1af38f3feb9e6) |
| 2026-12-20 04:49 | Issue INV-2026-0204 ($5000, due 25 min after issue) | `kola-supplier` | [9e7fc48d49…](https://stellar.expert/explorer/testnet/tx/9e7fc48d492683a498ef27851fbec1f2afce2c0cc4e082a057bac23a7e6f81c2) |
| 2026-12-20 04:49 | Confirm #26 | `kola-buyer-harbour` | [8d0de8c350…](https://stellar.expert/explorer/testnet/tx/8d0de8c350361d29eb2e1255f22d00b2f2e47afedfc942d5a3d3e2f18b481e08) |
| 2026-12-20 04:49 | Fund #26 | `kola-funder` | [e6ff93034a…](https://stellar.expert/explorer/testnet/tx/e6ff93034a9110ce8cb86c468dfbd4cb97af0067490001a4c98de1c885e83374) |
| 2026-12-20 04:50 | Issue INV-2026-0205 ($2800, due 25 min after issue) | `kola-supplier` | [771d8a819a…](https://stellar.expert/explorer/testnet/tx/771d8a819a191e1eea78d46a5e1f028e1a33f862c09559a987ab9263ebb864c7) |
| 2026-12-20 04:50 | Confirm #27 | `kola-buyer-harbour` | [a8aece1c47…](https://stellar.expert/explorer/testnet/tx/a8aece1c479b93f12baed5b5880b808f68539a624376267e64332f35455b8622) |
| 2026-12-20 04:50 | Fund #27 | `kola-funder` | [2bb515f0b8…](https://stellar.expert/explorer/testnet/tx/2bb515f0b8df38f77b9772657aa47fb74def808ce938a98ca04b853048720f52) |
| 2026-12-20 04:50 | Repay #23 on time | `kola-buyer-harbour` | [e876cf85d4…](https://stellar.expert/explorer/testnet/tx/e876cf85d422b20eb2c3dd5a46bbb9c4bee0347eec40e6d27fbeb5c524ca1940) |
| 2026-12-20 04:50 | Repay #27 on time | `kola-buyer-harbour` | [4ff56fa7ae…](https://stellar.expert/explorer/testnet/tx/4ff56fa7ae4d7acd55731871fa6e0b5b924c5e38d3e5a1817362a374a332cf83) |
| 2026-12-20 04:51 | Issue INV-2026-0206 ($8000, net 60) | `kola-supplier` | [47df5e0351…](https://stellar.expert/explorer/testnet/tx/47df5e035127a407c185b2703b3c1cd8838a36e50d4245aeb674748b6e1a8ef4) |
| 2026-12-20 04:51 | Confirm #28 (net 60, left for funders) | `kola-buyer-harbour` | [55a8ff4c84…](https://stellar.expert/explorer/testnet/tx/55a8ff4c84d1e15ceaca595a62140f65edd2b4bf0ee9586c76bb7bf6ab82a8db) |
| 2026-12-20 05:15 | Repay #24 late | `kola-buyer-harbour` | [226465210b…](https://stellar.expert/explorer/testnet/tx/226465210bcf01afa42077e88052564cfa1490f51d26b83a1ebb380410049457) |
| 2026-12-20 05:15 | Repay #25 late | `kola-buyer-harbour` | [633eecf931…](https://stellar.expert/explorer/testnet/tx/633eecf931ec9ad4bf51c4bb4fe3de188054f20ac208fff32b40ccf3b646260d) |
| | #26 (INV-2026-0204) left unpaid: it can be marked defaulted 7 days after its due date | | |
