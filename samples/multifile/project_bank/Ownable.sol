// SPDX-License-Identifier: MIT
pragma solidity ^0.8.0;

// Base access-control contract. Contains a DELIBERATE access-control bug so the
// linked project shows a cross-file (inherited) vulnerability.
contract Ownable {
    address public owner;

    constructor() {
        owner = msg.sender;
    }

    modifier onlyOwner() {
        require(msg.sender == owner, "not owner");
        _;
    }

    // BUG (access control): no onlyOwner — anyone can seize ownership.
    function setOwner(address newOwner) public {
        owner = newOwner;
    }
}
