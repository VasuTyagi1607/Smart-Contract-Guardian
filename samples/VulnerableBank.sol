// SPDX-License-Identifier: MIT
pragma solidity 0.8.19;

/// @title VulnerableBank - intentionally insecure demo contract
contract VulnerableBank {
    address public owner;
    mapping(address => uint256) public balances;

    constructor() {
        owner = msg.sender;
    }

    function deposit() external payable {
        balances[msg.sender] += msg.value;
    }

    // BUG: reentrancy - external call before state update
    function withdraw(uint256 amount) external {
        require(balances[msg.sender] >= amount, "insufficient");
        (bool ok, ) = msg.sender.call{value: amount}("");
        require(ok, "transfer failed");
        balances[msg.sender] -= amount;
    }

    // BUG: tx.origin authentication
    function transferTo(address to, uint256 amount) external {
        require(tx.origin == owner, "not owner");
        payable(to).transfer(amount);
    }

    // BUG: missing access control - anyone can take ownership
    function setOwner(address newOwner) public {
        owner = newOwner;
    }

    // BUG: unchecked low-level call return value
    function payout(address to, uint256 amount) external {
        to.call{value: amount}("");
    }
}
