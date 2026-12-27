# Phân tích một giao dịch lỗi: chuyển trái phiếu tới ví chưa KYC

Giao dịch này là giao dịch thật trên mạng local Hardhat, không phải trên Sepolia. Phần phân tích trên Tenderly **chưa chạy**.

Tạo lại bằng:

```bash
npm run debug:case
```

Lệnh trên dựng chain mới, gửi giao dịch lỗi và ghi đè [`debug-case-trace.json`](debug-case-trace.json). Hash và địa chỉ có thể khác giữa các lần chạy; số liệu dưới đây lấy từ file trace đang có trong repo.

## Giao dịch

| Trường | Giá trị |
|---|---|
| Hash | `0x84d7ac5173f303849d44c4803d0bcc9ab3f048bf1f752f649a4fb096e723a6ed` |
| Block | 32 |
| Status | 0 (thất bại) |
| Gas limit / gas đã dùng | 1000000 / 73930 |
| Từ (nhà đầu tư A, đã KYC) | `0x90F79bf6EB2c4f870365E785982E1f101E93b906` |
| Tới (Token trái phiếu) | `0xD862E0da5356A6a15e53D2f714128fE8d7eC5bDf` |
| Lời gọi | `transfer(0x15d34AAf54267DB7D7c367839AAf71A00a2C6A65, 40)` |
| Lý do revert | `Transfer not possible` |

A vừa được mint 100 trái phiếu. Người nhận B chưa làm KYC.

Giao dịch được gửi với `gasLimit` đặt tay. Nếu không đặt, EtherJs ước tính gas, gặp revert và không gửi gì lên chain, nên không có hash để trace.

## Trace

Lấy bằng `debug_traceTransaction` với `{ "tracer": "callTracer" }`. Rút gọn cây lời gọi (bỏ các `STATICCALL` hỏi địa chỉ implementation của proxy):

```text
CALL          Token (proxy).transfer(address,uint256)           revert "Transfer not possible"
└─ DELEGATECALL Token (implementation).transfer                 revert "Transfer not possible"
   └─ STATICCALL IdentityRegistry (proxy).isVerified(B)         trả false
      └─ DELEGATECALL IdentityRegistry (implementation).isVerified
         └─ STATICCALL IdentityRegistryStorage.storedIdentity(B) trả địa chỉ 0
```

Không có lời gọi nào tới `ModularCompliance`, và không có thay đổi số dư nào.

## Nguyên nhân

`Token.transfer` của T-REX 4.1.6 chỉ chuyển khi người nhận đã xác thực và compliance cho phép:

```solidity
if (_tokenIdentityRegistry.isVerified(_to) && _tokenCompliance.canTransfer(msg.sender, _to, _amount)) {
    ...
}
revert("Transfer not possible");
```

`storedIdentity(B)` trả địa chỉ 0: B chưa được đăng ký trong `IdentityRegistry`, nên `isVerified(B)` là `false`. Vế đầu của điều kiện sai, `canTransfer` không được gọi.

Cùng một thông báo `Transfer not possible` cũng xuất hiện khi compliance từ chối. Trace là cách phân biệt: ở đây lỗi nằm ở KYC, không phải ở compliance.

## Cách sửa

Hợp đồng chạy đúng; dữ liệu on-chain còn thiếu. Duyệt KYC cho B rồi gửi lại:

1. `POST /investors` với `{ "wallet": "<B>", "country": 704 }`.
2. `POST /investors/<B>/kyc/approve`.
3. B tự gửi giao dịch `addClaim` theo `call.to` và `call.data` trả về.
4. Kiểm tra `isVerified(B)` là `true`, rồi A gửi lại `transfer`.

Bước 3 của `npm run demo` thực hiện đúng trình tự này.

Để tránh tốn gas cho giao dịch chắc chắn lỗi, ứng dụng nên gọi `staticCall` (hoặc để EtherJs ước tính gas) trước khi gửi.

## Xem lại qua backend

`GET /transactions/<hash>` trả `status: "FAILED"` và `error: "Transfer not possible"`. Receipt không chứa dữ liệu revert, nên backend chạy lại lời gọi ở block ngay trước đó rồi giải mã.
