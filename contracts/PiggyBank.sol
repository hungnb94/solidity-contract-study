// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

contract PiggyBank {
    address public owner;
    mapping(address => uint256) public balances;

    event Deposited(address indexed from, uint256 amount);
    event Withdrawn(address indexed to, uint256 amount);
    error NotOwner(address caller);
    error NotEnoughBalance(
        address caller,
        uint256 balance,
        uint256 withdrawAmount
    );

    constructor() {
        owner = msg.sender;
    } // chạy đúng 1 lần, lúc deploy

    function deposit() external payable {
        balances[msg.sender] += msg.value;
        emit Deposited(msg.sender, msg.value);
    }

    function withdraw(uint256 amount) external {
        // if (msg.sender != owner) revert NotOwner(msg.sender);
        if (amount > balances[msg.sender])
            revert NotEnoughBalance(msg.sender, balances[msg.sender], amount);
        balances[msg.sender] -= amount;
        emit Withdrawn(msg.sender, amount);
    }

    function total() external view returns (uint256) {
        return address(this).balance;
    }

    function changeOwner(address newOwner) external {
        if (msg.sender != owner) revert NotOwner(msg.sender);
        owner = newOwner;
    }
}
