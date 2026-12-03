// SPDX-License-Identifier: MIT
pragma solidity ^0.8.0;

import "./Ownable.sol";
import "./SafeMathLib.sol";

// Entry contract. Imports the library and INHERITS Ownable, so analysing this
// one file pulls in the whole project. This is the "linked project" that Auto
// should detect as PROJECT mode.
contract Bank is Ownable {
    using SafeMathLib for uint256;

    mapping(address => uint256) public balances;

    function deposit() external payable {
        balances[msg.sender] = balances[msg.sender].add(msg.value);
    }

    // BUG (reentrancy): external call BEFORE the balance is zeroed. High risk.
    function withdraw() external {
        uint256 amount = balances[msg.sender];
        require(amount > 0, "nothing to withdraw");
        (bool ok, ) = msg.sender.call{value: amount}("");
        require(ok, "transfer failed");
        balances[msg.sender] = 0;
    }

    // Owner-only drain. Relies on the inherited (buggy) ownership from Ownable,
    // so a cross-file privilege-escalation path exists: setOwner -> drain.
    function emergencyDrain() external onlyOwner {
        payable(owner).transfer(address(this).balance);
    }
}
