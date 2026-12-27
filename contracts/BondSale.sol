// SPDX-License-Identifier: GPL-3.0
pragma solidity 0.8.17;

import "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import "@tokenysolutions/t-rex/contracts/token/IToken.sol";

contract BondSale {
    using SafeERC20 for IERC20;

    IToken public immutable bond;
    IERC20 public immutable cash;
    address public immutable treasury;
    uint256 public immutable price;
    uint256 public immutable maxSupply;

    error InvalidConfiguration();
    error QuantityIsZero();
    error OfferingLimitExceeded(uint256 requested, uint256 remaining);

    event BondPurchased(address indexed buyer, uint256 quantity, uint256 cost);

    constructor(IToken bond_, IERC20 cash_, address treasury_, uint256 price_, uint256 maxSupply_) {
        if (
            address(bond_) == address(0) || address(cash_) == address(0) || treasury_ == address(0) || price_ == 0
                || maxSupply_ == 0
        ) {
            revert InvalidConfiguration();
        }
        bond = bond_;
        cash = cash_;
        treasury = treasury_;
        price = price_;
        maxSupply = maxSupply_;
    }

    function remaining() public view returns (uint256) {
        uint256 supply = bond.totalSupply();
        return supply >= maxSupply ? 0 : maxSupply - supply;
    }

    function buy(uint256 quantity) external {
        if (quantity == 0) revert QuantityIsZero();
        uint256 available = remaining();
        if (quantity > available) revert OfferingLimitExceeded(quantity, available);

        uint256 cost = quantity * price;
        cash.safeTransferFrom(msg.sender, treasury, cost);
        bond.mint(msg.sender, quantity);
        emit BondPurchased(msg.sender, quantity, cost);
    }
}
