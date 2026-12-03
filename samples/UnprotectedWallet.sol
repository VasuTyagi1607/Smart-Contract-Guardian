// SPDX-License-Identifier: MIT
pragma solidity 0.8.19;

/// @title UnprotectedWallet - missing access control (takeover + drain)
/// @dev setOwner() has no authorization, so anyone can make themselves owner
///      and then withdraw the entire balance.
contract UnprotectedWallet {
    address public owner;

    constructor() payable {
        owner = msg.sender;
    }

    function deposit() external payable {}

    // BUG: no onlyOwner — anyone can seize ownership
    function setOwner(address newOwner) public {
        owner = newOwner;
    }

    function withdraw() external {
        require(msg.sender == owner, "not owner");
        payable(msg.sender).transfer(address(this).balance);
    }
}
