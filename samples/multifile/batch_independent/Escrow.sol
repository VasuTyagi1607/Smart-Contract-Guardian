// SPDX-License-Identifier: MIT
pragma solidity ^0.8.0;

// Independent contract #3 — REENTRANCY.
// Refund sends ether before clearing the deposit, so a malicious contract can
// re-enter refund() and drain the escrow.
contract Escrow {
    mapping(address => uint256) public deposits;

    function depositFor(address beneficiary) external payable {
        deposits[beneficiary] += msg.value;
    }

    // BUG (reentrancy): state updated AFTER the external call.
    function refund() external {
        uint256 amount = deposits[msg.sender];
        require(amount > 0, "no deposit");
        (bool ok, ) = msg.sender.call{value: amount}("");
        require(ok, "refund failed");
        deposits[msg.sender] = 0;
    }
}
