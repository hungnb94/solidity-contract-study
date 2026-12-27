// SPDX-License-Identifier: GPL-3.0
pragma solidity 0.8.17;

import "./CouponDistributor.sol";

/// @custom:oz-upgrades-unsafe-allow missing-initializer
contract CouponDistributorV2 is CouponDistributor {
    mapping(uint256 => mapping(address => uint256)) public reassignedUnits;

    error InvalidReassignment();

    event ClaimReassigned(uint256 indexed couponId, address indexed lostWallet, address indexed newWallet, uint256 units);

    function entitledUnits(uint256 couponId, address wallet) public view override returns (uint256) {
        return super.entitledUnits(couponId, wallet) + reassignedUnits[couponId][wallet];
    }

    function reassignClaim(uint256 couponId, address lostWallet, address newWallet) external onlyOwner {
        if (lostWallet == newWallet || lostWallet == address(0) || newWallet == address(0)) {
            revert InvalidReassignment();
        }
        if (claimed[couponId][lostWallet]) revert AlreadyClaimed(couponId, lostWallet);
        if (claimed[couponId][newWallet]) revert AlreadyClaimed(couponId, newWallet);
        if (!bond.identityRegistry().isVerified(newWallet)) revert WalletNotVerified(newWallet);
        uint256 units = entitledUnits(couponId, lostWallet);
        if (units == 0) revert NothingToClaim(couponId, lostWallet);

        claimed[couponId][lostWallet] = true;
        delete reassignedUnits[couponId][lostWallet];
        reassignedUnits[couponId][newWallet] += units;
        emit ClaimReassigned(couponId, lostWallet, newWallet, units);
    }

    function version() external pure returns (uint256) {
        return 2;
    }
}
