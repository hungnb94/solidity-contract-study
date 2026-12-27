# Token hóa trái phiếu theo ERC-3643

Bài tập lớn: phát hành trái phiếu doanh nghiệp dưới dạng token. Chỉ nhà đầu tư đã KYC mới được nắm giữ, và tiền lãi được trả theo số dư tại ngày chốt.

> **Khi quay lại dự án:** đọc [Tiến độ](#1-tiến-độ), rồi [Quyết định đã chốt](#4-quyết-định-đã-chốt). Xong việc nào thì đánh dấu việc đó.

## 1. Tiến độ

**Trạng thái (27/12/2026):** phần chạy trên mạng local đã xong và đã kiểm tra: 48 test contract, 76 test backend, typecheck và demo 8 bước đều qua; demo cũng chạy được từ một bản clone sạch. Phần Sepolia và Tenderly **chưa chạy**, nên Ngày 5 và Ngày 9 chưa được đánh dấu.

`PiggyBank.sol`, `scripts/check.js` và `scripts/deploy.js` là bài luyện tập, giữ lại để tham khảo.

**Việc tiếp theo:** deploy, nâng cấp và verify trên [Sepolia](#sepolia-chưa-chạy), rồi phân tích một giao dịch lỗi trên Tenderly. Hai việc này cần ví thử nghiệm và tài khoản của bạn.

### Tuần 1: smart contract

- [x] **Ngày 1: nền dự án.** Cài thư viện, sửa `hardhat.config.js` theo [mục 7](#7-cài-đặt-và-chạy), viết `MockUSD` (ERC-20, 6 số thập phân) và test.
  - *Xong khi:* `npx hardhat build` và `npx hardhat test` chạy qua.
  - *Hiện trạng:* Xong, đã kiểm tra trên mạng local.
- [x] **Ngày 2: ERC-3643.** Viết hàm deploy bộ T-REX và hàm cấp KYC, dùng chung cho test và script.
  - *Xong khi:* test T1, T2, T3 qua.
  - *Hiện trạng:* Xong, đã kiểm tra trên mạng local.
- [x] **Ngày 3: `BalanceHistoryModule`.** Lưu lịch sử số dư theo block.
  - *Xong khi:* test T4, T5 qua.
  - *Hiện trạng:* Xong, đã kiểm tra trên mạng local.
- [x] **Ngày 4: `BondSale` và `CouponDistributor` V1.** Mua trái phiếu, công bố kỳ lãi, nhận lãi.
  - *Xong khi:* test T6 đến T9 qua.
  - *Hiện trạng:* Xong, đã kiểm tra trên mạng local.
- [ ] **Ngày 5: proxy và testnet.** Viết `CouponDistributorV2`, test nâng cấp, deploy và verify trên Sepolia.
  - *Xong khi:* test T10, T11 qua, địa chỉ contract đã lưu trong `deployments/sepolia.json`.
  - *Hiện trạng:* Phần local (V2, test T10, T11, script deploy và nâng cấp) đã kiểm tra; script verify đã viết nhưng chưa chạy. Deploy và verify trên Sepolia **chưa chạy**, chưa có `deployments/sepolia.json`.

### Tuần 2: tích hợp NodeJS

- [x] **Ngày 6: khung backend.** TypeScript, Express, SQLite, kết nối EtherJs, đọc thông tin token và số dư.
  - *Xong khi:* `GET /bond` trả đúng dữ liệu on-chain.
  - *Hiện trạng:* Xong, đã kiểm tra trên mạng local.
- [x] **Ngày 7: ghi dữ liệu on-chain.** API duyệt/thu hồi KYC, công bố lãi; theo dõi trạng thái giao dịch.
  - *Xong khi:* duyệt KYC qua API, sau đó `isVerified` trả về `true`.
  - *Hiện trạng:* Xong, đã kiểm tra trên mạng local.
- [x] **Ngày 8: indexer.** Đọc event, lưu database, dựng danh sách trái chủ.
  - *Xong khi:* tắt indexer, tạo giao dịch, bật lại thì số dư trong database vẫn khớp on-chain.
  - *Hiện trạng:* Xong, đã kiểm tra trên mạng local.
- [ ] **Ngày 9: debug.** Giải mã lỗi revert, phân tích một giao dịch thất bại trên Tenderly.
  - *Xong khi:* có `docs/debug-case.md` ghi nguyên nhân, trace và cách sửa.
  - *Hiện trạng:* Phần local đã có: giải mã revert và [`docs/debug-case.md`](docs/debug-case.md) với trace thật từ Hardhat. Phân tích trên Tenderly **chưa chạy**.
- [x] **Ngày 10: demo.** Viết script chạy hết [kịch bản demo](#9-kịch-bản-demo), hoàn thiện tài liệu.
  - *Xong khi:* người khác clone repo và chạy được demo chỉ nhờ README.
  - *Hiện trạng:* Xong, đã kiểm tra trên mạng local.

**Nếu thiếu thời gian**, cắt theo thứ tự: giao diện web (vốn đã ngoài phạm vi), `BondSale` (thay bằng agent mint trực tiếp), API công bố lãi (thay bằng script). Không cắt test, proxy và indexer.

## 2. Mục tiêu

| Yêu cầu của công ty | Phần đáp ứng |
|---|---|
| Ít nhất 2 ngôn ngữ | Solidity, TypeScript |
| Ít nhất 2 nền tảng | EVM blockchain, NodeJS backend |
| Viết và deploy contract có proxy | `CouponDistributor` (UUPS), nâng cấp V1 lên V2 |
| Hiểu ERC-20 và ERC-3643 | `MockUSD` và token trái phiếu |
| Gọi hàm, cập nhật dữ liệu on-chain | API KYC và trả lãi |
| Debug, hiểu event on-chain | Indexer, giải mã revert, Tenderly |

**Ngoài phạm vi:** giao diện web, KYC thật, tiền thật, mainnet, sàn giao dịch thứ cấp.

**Mở rộng nếu còn thời gian:** hoàn gốc khi đáo hạn, giới hạn số dư (`MaxBalanceModule`), chặn quốc gia (`CountryRestrictModule`), ứng dụng web/mobile.

## 3. Kiến trúc

```text
  Nhà đầu tư (ví riêng)           Tổ chức phát hành
          |                               |
          |                        Backend NodeJS -------- SQLite
          |                        API + indexer
          |                               |
          | mua, chuyển, nhận lãi         | KYC, công bố lãi, đọc event
          v                               v
  +---------------------- EVM (Sepolia) -----------------------+
  |  BondSale ------- mint -----> Token ERC-3643               |
  |     |                          |         |                 |
  |     | thu tiền                 |         | hỏi KYC         |
  |     v                          |         v                 |
  |  MockUSD                       |   IdentityRegistry        |
  |     ^                          |         |                 |
  |     | trả lãi                  |         v                 |
  |     |                          |   ONCHAINID + ClaimIssuer |
  |     |                          v                           |
  |     |                   ModularCompliance                  |
  |     |                          | báo mọi thay đổi số dư    |
  |     |                          v                           |
  |  CouponDistributor ---> BalanceHistoryModule               |
  |  (proxy UUPS)     hỏi số dư tại block chốt                 |
  +------------------------------------------------------------+
```

### Contract

| Contract | Nguồn | Nhiệm vụ |
|---|---|---|
| Bộ T-REX (Token, registry, compliance) | Thư viện | Token trái phiếu ERC-3643 |
| ONCHAINID (Identity, ClaimIssuer, IdFactory) | Thư viện | Định danh và chứng nhận KYC |
| `MockUSD` | Tự viết | Tiền thanh toán giả lập, ERC-20 |
| `BalanceHistoryModule` | Tự viết | Module compliance lưu số dư theo block |
| `BondSale` | Tự viết | Thu mUSD và mint trái phiếu trong cùng một giao dịch |
| `CouponDistributor` | Tự viết | Công bố kỳ lãi, cho trái chủ nhận lãi |

### Vai trò và khóa

| Vai trò | Quyền | Người giữ khóa |
|---|---|---|
| Owner | Deploy, nâng cấp, tạo ONCHAINID, công bố lãi, thu hồi claim | Backend |
| Agent | Đăng ký nhà đầu tư, mint, đóng băng, khôi phục ví | Backend; `BondSale` cũng cần quyền này trên Token |
| Claim signer | Ký chứng nhận KYC | Backend |
| Nhà đầu tư | Thêm claim, mua, chuyển, nhận lãi | Chính nhà đầu tư |

Backend **không bao giờ** giữ khóa của nhà đầu tư. API chỉ trả về calldata để họ tự ký. Trong demo, script đóng vai nhà đầu tư với ví thử nghiệm.

## 4. Quyết định đã chốt

| Quyết định | Lý do |
|---|---|
| Dùng T-REX 4.1.6, không tự viết ERC-3643 | Chuẩn lớn, tự viết dễ sai và không kịp |
| OpenZeppelin **4.9.6**, không dùng v5 | T-REX 4.1.6 được viết cho OpenZeppelin v4 |
| Hai compiler: 0.8.17 và 0.8.28 | T-REX khóa cứng ở 0.8.17, `PiggyBank` cần 0.8.28 |
| Trái phiếu có 0 số thập phân | Không chia lẻ, tiền lãi là phép nhân nguyên, không có sai số làm tròn |
| Lịch sử số dư nằm trong module compliance | Token T-REX không có snapshot; module được gọi khi mint, burn và chuyển nên không phải sửa token |
| Nhà đầu tư tự nhận lãi (pull) | Không phải lặp qua mọi trái chủ, một ví lỗi không chặn người khác |
| Chỉ `CouponDistributor` tự nâng cấp bằng UUPS | Đủ để học proxy; T-REX đã có cơ chế proxy riêng |
| SQLite | Không cần cài server, có transaction cho indexer |

## 5. Thiết kế chi tiết

### KYC

1. Owner tạo ONCHAINID cho nhà đầu tư bằng `IdFactory.createIdentity`.
2. Claim signer ký `keccak256(abi.encode(identity, topic, data))` bằng `signMessage`.
3. Nhà đầu tư gọi `identity.addClaim(...)` từ ví của mình.
4. Agent gọi `IdentityRegistry.registerIdentity(wallet, identity, country)`.
5. `isVerified(wallet)` trả về `true`.

**Thu hồi** gồm hai giao dịch: owner gọi `ClaimIssuer.revokeClaimBySignature`, rồi agent gọi `IdentityRegistry.deleteIdentity(wallet)`. Giao dịch đầu chưa đủ: `ClaimIssuer` ghi danh sách thu hồi theo đúng bytes của chữ ký, trong khi cùng một chữ ký còn cách viết khác (`v` là 0/1 thay vì 27/28). Nhà đầu tư giữ khóa identity của mình nên có thể thêm lại claim bằng cách viết đó. Khi ví không còn trong registry, `isVerified` vẫn là `false` cho đến khi được duyệt lại. Nếu bị ngắt giữa hai giao dịch, gọi thu hồi lần nữa.

**Quyền riêng tư:** `data` chỉ chứa mã tham chiếu ngẫu nhiên. Không đưa tên, số giấy tờ hay hash của chúng lên chain, vì hash của dữ liệu dễ đoán có thể bị dò ngược.

### `BondSale`

- `buy(quantity)`: kiểm tra giới hạn phát hành, chuyển `quantity * price` mUSD vào ví phát hành, rồi gọi `token.mint(msg.sender, quantity)`.
- Token tự từ chối người mua chưa KYC, khi đó cả giao dịch revert và tiền không bị trừ.

### `BalanceHistoryModule`

- Kế thừa `AbstractModule`, dùng thư viện `Checkpoints` của OpenZeppelin.
- `balanceOfAt(compliance, account, blockNumber)` và `totalSupplyAt(compliance, blockNumber)`.
- Phải gắn **trước lần mint đầu tiên**. `canComplianceBind` trả về `false` nếu `totalSupply > 0`.
- Không gỡ module hoặc đổi compliance sau khi phát hành, nếu không lịch sử sẽ thiếu.

### `CouponDistributor` V1

- `declareCoupon(recordBlock, amountPerBond)`: `recordBlock` phải nằm trong quá khứ; nạp đủ `totalSupplyAt * amountPerBond` ngay lúc công bố.
- Mỗi `recordBlock` chỉ dùng cho **một** kỳ lãi (`RecordBlockAlreadyUsed`), nên gọi lại `POST /coupons` không nạp và trả lãi hai lần.
- `claim(couponId)`: trả `balanceOfAt * amountPerBond`, mỗi ví một lần cho mỗi kỳ. Người nhận phải còn KYC hợp lệ; nếu KYC bị thu hồi, tiền nằm lại trong contract đến khi KYC được cấp lại.
- Event: `CouponDeclared`, `CouponClaimed`. Dùng custom error.
- Cập nhật trạng thái trước khi chuyển tiền để chống reentrancy.

### `CouponDistributor` V2

Thêm `reassignClaim(couponId, lostWallet, newWallet)`. Khi một ví bị mất, `recoveryAddress` của T-REX chuyển trái phiếu sang ví mới, nhưng tiền lãi của các kỳ đã chốt vẫn thuộc ví cũ. V1 không xử lý được, đó là lý do thật để nâng cấp. Biến mới phải thêm vào cuối, không đổi thứ tự biến cũ.

### Backend

| API | Việc thực hiện |
|---|---|
| `GET /bond` | Tên, tổng cung, trạng thái |
| `POST /investors` | Tạo hồ sơ và ONCHAINID |
| `POST /investors/:wallet/kyc/approve` | Ký claim, đăng ký, trả calldata `addClaim` cho nhà đầu tư |
| `POST /investors/:wallet/kyc/revoke` | Thu hồi claim và xóa ví khỏi `IdentityRegistry` |
| `GET /holders` | Danh sách trái chủ từ indexer |
| `POST /coupons` | Công bố kỳ lãi |
| `GET /coupons/:id` | Đã nhận và chưa nhận |
| `GET /transactions/:hash` | Trạng thái, lý do lỗi đã giải mã |

- **Giao dịch:** gửi tuần tự theo từng ví để không trùng nonce, lưu `PENDING`, `MINED` hoặc `FAILED`. Gọi `staticCall` trước để bắt lỗi khi chưa tốn gas.
- **Trả lời 202:** giao dịch chưa vào block trong 60 giây, body có `hash` và `purpose`. Với `POST /coupons`, `purpose` là `approve-coupon-funding` nghĩa là kỳ lãi **chưa** được công bố: đợi giao dịch đó vào block rồi gọi lại.
- **Bảo vệ API:** các API `POST` cần header `x-api-key`. Backend chỉ bind `127.0.0.1`.
- **Đầu vào:** số tiền là chuỗi số nguyên theo đơn vị nhỏ nhất (5 mUSD là `"5000000"`); trường lạ bị từ chối.

### Indexer

- Đọc bằng `getLogs` theo khoảng block, không chỉ dựa vào `contract.on`, vì event sẽ mất khi ngắt kết nối.
- Lưu event và con trỏ block trong **cùng một** transaction database.
- Khóa duy nhất `(tx_hash, log_index)` để đọc lại không bị trùng.
- Chờ một số block xác nhận, lưu `block_hash`; nếu hash thay đổi (reorg) thì xóa và đọc lại từ block đó.
- Kiểm tra chéo: tổng số dư trong database phải bằng `totalSupply()`.

## 6. Test bắt buộc

| Mã | Tình huống | Kết quả mong đợi |
|---|---|---|
| T1 | Mint cho ví đã KYC | Thành công |
| T2 | Chuyển cho ví chưa KYC | Revert `Transfer not possible` |
| T3 | Thu hồi claim rồi chuyển đến ví đó | `isVerified` là `false`, giao dịch revert |
| T4 | Mint, chuyển, burn rồi hỏi số dư ở block cũ | Đúng số dư tại block đó |
| T5 | Contract lạ gọi hàm ghi của module | Revert |
| T6 | Mua khi chưa KYC hoặc vượt giới hạn | Revert, mUSD không đổi |
| T7 | A bán sau block chốt | A vẫn nhận lãi theo số dư lúc chốt |
| T8 | Nhận lãi hai lần | Lần hai revert |
| T9 | Công bố với block tương lai hoặc không đủ tiền | Revert |
| T10 | Nâng cấp V1 lên V2 | Kỳ lãi và trạng thái đã nhận giữ nguyên |
| T11 | Người không phải owner nâng cấp | Revert |

## 7. Cài đặt và chạy

Cần Node từ 22.13.

```bash
npm install
npm --prefix backend install
```

Phiên bản thư viện được ghim trong `package.json`. Cấu hình hai compiler và `npmFilesToBuild` nằm trong `hardhat.config.js`.

### Kiểm tra và demo

```bash
npx hardhat build
npx hardhat test
npm --prefix backend run typecheck
npm --prefix backend test
npm run demo          # 8 bước ở mục 9, trên chain local dùng một lần
npm run debug:case    # tạo lại giao dịch lỗi và file trace
```

`npm run demo` tự dựng chain và backend, rồi dừng đúng những gì nó đã tạo.

GitHub Actions (`.github/workflows/ci.yml`) chạy build, typecheck và hai bộ test cho mỗi pull request và mỗi lần `main` thay đổi. CI không chạy demo.

### Chạy backend với node local

```bash
npx hardhat node                                                  # terminal 1
npx hardhat run scripts/deploy-bond.js --network localhost        # terminal 2
npm --prefix backend start                                        # terminal 2
```

API ở `http://127.0.0.1:3000`, API key mặc định `local-dev-key`. Khi khởi động lại node, xóa `backend/data/` vì database gắn với deployment cũ.

Nâng cấp `CouponDistributor`: `npx hardhat run scripts/upgrade-coupon.js --network localhost`.

### Cấu hình backend

| Biến | Mặc định local |
|---|---|
| `RPC_URL` | `http://127.0.0.1:8545` |
| `DEPLOYMENT_FILE` | `../deployments/localhost.json` |
| `ARTIFACTS_DIR` | `../artifacts` |
| `DATABASE_PATH` | `data/bond.sqlite` |
| `PORT` | `3000` |
| `API_KEY` | `local-dev-key` |
| `OWNER_PRIVATE_KEY`, `AGENT_PRIVATE_KEY`, `CLAIM_SIGNER_PRIVATE_KEY` | tài khoản thử nghiệm 0, 1, 2 của Hardhat |
| `INDEXER_CONFIRMATIONS` | `0` (ngoài local: `5`) |
| `INDEXER_BLOCK_RANGE`, `INDEXER_POLL_MS` | `500`, `500` |

Ngoài chain id 31337, `API_KEY` và ba khóa riêng là bắt buộc.

### Sepolia (chưa chạy)

Các lệnh dưới đây đã chuẩn bị nhưng **chưa từng chạy**. Đặt các biến trong [`.env.example`](.env.example) vào shell (Hardhat không tự đọc file `.env`), dùng ví riêng không chứa tiền thật.

```bash
npx hardhat run scripts/deploy-bond.js --network sepolia
npx hardhat run scripts/verify-bond.js --network sepolia
npx hardhat run scripts/upgrade-coupon.js --network sepolia
```

Tenderly cũng chưa thử: sau khi verify, mở một giao dịch lỗi bằng giao diện web của Tenderly.

### Cấu trúc thư mục

```text
contracts/      Contract tự viết
test/           Test Hardhat
scripts/        Deploy, nâng cấp, verify, demo, debug; hàm dùng chung ở scripts/lib/
deployments/    Địa chỉ contract theo mạng (localhost.json không commit)
backend/src/    http, application, chain, indexer, persistence
backend/test/   Test backend
docs/           Ghi chú debug
```

## 8. Điều đã kiểm chứng và rủi ro

Ngày 27/12/2026 đã chạy một bản thử ngoài repo, trên mạng local của Hardhat 3.25.0, với đúng các phiên bản ở mục 7. Luồng deploy T-REX, KYC, mint, chặn chuyển, chốt số dư, trả lãi, nâng cấp UUPS và thu hồi KYC **chạy được**. `BondSale`, `reassignClaim` và backend được viết sau đó và đã qua test trên mạng local. Chưa thử: Sepolia và Tenderly.

Lưu ý rút ra:

- **Lỗi `HHE1000: Artifact not found`:** Hardhat 3 không tạo artifact cho contract trong npm nếu chỉ `import`. Phải khai báo `npmFilesToBuild`.
- **Hai contract cùng tên `ImplementationAuthority`** có thể xuất hiện; dùng tên đầy đủ `@onchain-id/solidity/contracts/proxy/ImplementationAuthority.sol:ImplementationAuthority`.
- **Lỗi `Missing initializer` khi nâng cấp V2:** plugin OpenZeppelin bắt V2 có initializer. Nếu V2 không cần khởi tạo gì, thêm chú thích `/// @custom:oz-upgrades-unsafe-allow missing-initializer`.
- **Kích thước `TREXFactory` là 23.495 byte**, sát giới hạn 24.576. Giữ optimizer bật.
- **Gas:** deploy `TREXFactory` khoảng 5,2 triệu, `deployTREXSuite` khoảng 3,8 triệu. Chuẩn bị đủ Sepolia ETH từ faucet.
- **Token mới tạo ở trạng thái pause.** Agent phải gọi `unpause()` thì mới chuyển được.
- **Thu hồi claim không đủ để chặn một ví.** `ClaimIssuer` khóa theo bytes của chữ ký và chấp nhận nhiều cách viết của cùng một chữ ký, nên phải xóa cả ví khỏi `IdentityRegistry`.
- **KYC chỉ kiểm tra bên nhận.** Ví bị thu hồi KYC vẫn gửi đi được; muốn chặn cả chiều gửi thì dùng `setAddressFrozen`.

Rủi ro còn lại:

- **Sepolia có thể bị thay thế.** Các nguồn nói khác nhau về ngày ngừng hỗ trợ. Kiểm tra trang networks của ethereum.org trước Ngày 5; đổi mạng chỉ là đổi cấu hình.
- **Tenderly với Hardhat 3:** chưa kiểm tra plugin. Kế hoạch dùng giao diện web Tenderly với contract đã verify, không phụ thuộc plugin.
- **Giấy phép:** T-REX dùng GPL-3.0. Contract kế thừa từ nó nên dùng GPL-3.0; hỏi công ty trước khi đưa vào sản phẩm đóng.
- **Pháp lý:** đây là bài học kỹ thuật, không phải hướng dẫn phát hành chứng khoán thật.

## 9. Kịch bản demo

Giá một trái phiếu 100 mUSD, lãi 5 mUSD mỗi trái phiếu mỗi kỳ.

1. A chưa KYC, mua bị từ chối. Duyệt KYC cho A, A mua 100 trái phiếu.
2. A chuyển 40 cho B chưa KYC, bị từ chối. Mở giao dịch lỗi trên Tenderly.
3. Duyệt KYC cho B, chuyển lại thành công: A có 60, B có 40.
4. Chốt số dư, sau đó A chuyển nốt 60 cho B.
5. Công bố lãi 500 mUSD. A vẫn nhận 300, B nhận 200.
6. Nâng cấp `CouponDistributor` lên V2, dữ liệu kỳ lãi giữ nguyên.
7. Tắt indexer, tạo giao dịch, bật lại: danh sách trái chủ vẫn đúng.
8. Thu hồi KYC của B, chuyển đến B bị từ chối.

Ở bước 2, cần đặt `gasLimit` thủ công để gửi giao dịch lỗi lên chain. Nếu không, EtherJs báo lỗi ngay khi ước tính gas và Tenderly không có gì để xem.

## 10. Tiêu chí hoàn thành

- [x] 11 test ở mục 6 đều qua
- [ ] Contract đã verify trên testnet, có ít nhất một lần nâng cấp
- [x] Indexer bật lại không mất và không trùng event
- [x] Có ghi chú phân tích một giao dịch lỗi
- [x] Script demo chạy hết 8 bước
- [x] Không có khóa riêng hay dữ liệu cá nhân trong repo và trên chain

## 11. Tài liệu

- [Roadmap Blockchain](https://roadmap.sh/blockchain)
- [ERC-20](https://eips.ethereum.org/EIPS/eip-20) và [ERC-3643](https://eips.ethereum.org/EIPS/eip-3643)
- [Hardhat](https://hardhat.org/docs), [ethers v6](https://docs.ethers.org/v6/), [OpenZeppelin 4.x](https://docs.openzeppelin.com/contracts/4.x/)
- [OpenZeppelin Upgrades](https://docs.openzeppelin.com/upgrades-plugins/)
- [Tenderly](https://docs.tenderly.co/)
