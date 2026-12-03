// SPDX-License-Identifier: MIT
pragma solidity 0.8.19;

/// @title EtherStore - classic reentrancy (cleanly drainable in 0.8.x)
/// @dev State is zeroed AFTER the external call, and the balance is set (not
///      decremented), so a re-entrant attacker can drain the whole pool.
contract EtherStore {
    mapping(address => uint256) public balances;

    function deposit() external payable {
        balances[msg.sender] += msg.value;
    }

    function withdraw() external {
        uint256 bal = balances[msg.sender];
        require(bal > 0, "no balance");
        // BUG: interaction before effect — re-entrancy drains the contract
        (bool sent, ) = msg.sender.call{value: bal}("");
        require(sent, "send failed");
        balances[msg.sender] = 0;
    }

    function poolBalance() external view returns (uint256) {
        return address(this).balance;
    }
}
