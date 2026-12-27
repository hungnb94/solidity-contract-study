// SPDX-License-Identifier: GPL-3.0
pragma solidity 0.8.17;

import "@openzeppelin/contracts/utils/Checkpoints.sol";
import "@tokenysolutions/t-rex/contracts/compliance/modular/IModularCompliance.sol";
import "@tokenysolutions/t-rex/contracts/compliance/modular/modules/AbstractModule.sol";
import "@tokenysolutions/t-rex/contracts/token/IToken.sol";

contract BalanceHistoryModule is AbstractModule {
    using Checkpoints for Checkpoints.History;

    mapping(address => mapping(address => Checkpoints.History)) private _balances;
    mapping(address => Checkpoints.History) private _supplies;

    function moduleTransferAction(address from, address to, uint256 value) external override onlyComplianceCall {
        _decreaseBalance(from, value);
        _increaseBalance(to, value);
    }

    function moduleMintAction(address to, uint256 value) external override onlyComplianceCall {
        _increaseBalance(to, value);
        _supplies[msg.sender].push(_supplies[msg.sender].latest() + value);
    }

    function moduleBurnAction(address from, uint256 value) external override onlyComplianceCall {
        _decreaseBalance(from, value);
        _supplies[msg.sender].push(_supplies[msg.sender].latest() - value);
    }

    function moduleCheck(address, address, uint256, address) external pure override returns (bool) {
        return true;
    }

    function balanceOfAt(address compliance, address account, uint256 blockNumber) external view returns (uint256) {
        return _balances[compliance][account].getAtBlock(blockNumber);
    }

    function totalSupplyAt(address compliance, uint256 blockNumber) external view returns (uint256) {
        return _supplies[compliance].getAtBlock(blockNumber);
    }

    function canComplianceBind(address compliance) external view override returns (bool) {
        return IToken(IModularCompliance(compliance).getTokenBound()).totalSupply() == 0;
    }

    function isPlugAndPlay() external pure override returns (bool) {
        return false;
    }

    function name() external pure override returns (string memory) {
        return "BalanceHistoryModule";
    }

    function _increaseBalance(address account, uint256 value) private {
        Checkpoints.History storage history = _balances[msg.sender][account];
        history.push(history.latest() + value);
    }

    function _decreaseBalance(address account, uint256 value) private {
        Checkpoints.History storage history = _balances[msg.sender][account];
        history.push(history.latest() - value);
    }
}
