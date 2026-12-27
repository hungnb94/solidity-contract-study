// SPDX-License-Identifier: GPL-3.0
pragma solidity 0.8.17;

import "@openzeppelin/contracts-upgradeable/access/OwnableUpgradeable.sol";
import "@openzeppelin/contracts-upgradeable/proxy/utils/UUPSUpgradeable.sol";
import "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import "@tokenysolutions/t-rex/contracts/token/IToken.sol";

import "./BalanceHistoryModule.sol";

contract CouponDistributor is OwnableUpgradeable, UUPSUpgradeable {
    using SafeERC20 for IERC20;

    struct Coupon {
        uint256 recordBlock;
        uint256 amountPerBond;
    }

    IERC20 public cash;
    BalanceHistoryModule public history;
    IToken public bond;
    address public compliance;
    Coupon[] private _coupons;
    mapping(uint256 => bool) public recordBlockUsed;
    mapping(uint256 => mapping(address => bool)) public claimed;

    error InvalidConfiguration();
    error RecordBlockNotPast(uint256 recordBlock, uint256 currentBlock);
    error RecordBlockAlreadyUsed(uint256 recordBlock);
    error AmountIsZero();
    error NoBondsAtRecordBlock(uint256 recordBlock);
    error CouponNotFound(uint256 couponId);
    error AlreadyClaimed(uint256 couponId, address wallet);
    error NothingToClaim(uint256 couponId, address wallet);
    error WalletNotVerified(address wallet);

    event CouponDeclared(uint256 indexed couponId, uint256 recordBlock, uint256 amountPerBond, uint256 totalAmount);
    event CouponClaimed(uint256 indexed couponId, address indexed wallet, uint256 amount);

    /// @custom:oz-upgrades-unsafe-allow constructor
    constructor() {
        _disableInitializers();
    }

    function initialize(IERC20 cash_, BalanceHistoryModule history_, IToken bond_) external initializer {
        if (address(cash_) == address(0) || address(history_) == address(0) || address(bond_) == address(0)) {
            revert InvalidConfiguration();
        }
        __Ownable_init();
        __UUPSUpgradeable_init();
        cash = cash_;
        history = history_;
        bond = bond_;
        compliance = address(bond_.compliance());
    }

    function declareCoupon(uint256 recordBlock, uint256 amountPerBond) external onlyOwner returns (uint256 couponId) {
        if (recordBlock >= block.number) revert RecordBlockNotPast(recordBlock, block.number);
        if (recordBlockUsed[recordBlock]) revert RecordBlockAlreadyUsed(recordBlock);
        if (amountPerBond == 0) revert AmountIsZero();
        uint256 supply = history.totalSupplyAt(compliance, recordBlock);
        if (supply == 0) revert NoBondsAtRecordBlock(recordBlock);

        couponId = _coupons.length;
        _coupons.push(Coupon(recordBlock, amountPerBond));
        recordBlockUsed[recordBlock] = true;
        uint256 totalAmount = supply * amountPerBond;
        emit CouponDeclared(couponId, recordBlock, amountPerBond, totalAmount);
        cash.safeTransferFrom(msg.sender, address(this), totalAmount);
    }

    function claim(uint256 couponId) external {
        Coupon memory coupon = couponAt(couponId);
        if (claimed[couponId][msg.sender]) revert AlreadyClaimed(couponId, msg.sender);
        if (!bond.identityRegistry().isVerified(msg.sender)) revert WalletNotVerified(msg.sender);
        uint256 units = entitledUnits(couponId, msg.sender);
        if (units == 0) revert NothingToClaim(couponId, msg.sender);

        claimed[couponId][msg.sender] = true;
        uint256 amount = units * coupon.amountPerBond;
        emit CouponClaimed(couponId, msg.sender, amount);
        cash.safeTransfer(msg.sender, amount);
    }

    function couponCount() external view returns (uint256) {
        return _coupons.length;
    }

    function couponAt(uint256 couponId) public view returns (Coupon memory) {
        if (couponId >= _coupons.length) revert CouponNotFound(couponId);
        return _coupons[couponId];
    }

    function entitledUnits(uint256 couponId, address wallet) public view virtual returns (uint256) {
        return history.balanceOfAt(compliance, wallet, couponAt(couponId).recordBlock);
    }

    function _authorizeUpgrade(address) internal override onlyOwner {}
}
