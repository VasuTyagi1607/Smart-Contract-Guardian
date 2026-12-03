// SPDX-License-Identifier: MIT
pragma solidity ^0.8.0;

// Independent contract #1 — BAD RANDOMNESS.
// The winner is derived from block values a miner can influence/predict.
contract Lottery {
    address[] public players;

    function enter() external payable {
        require(msg.value == 1 ether, "1 ether to enter");
        players.push(msg.sender);
    }

    // BUG (bad randomness): block.timestamp + blockhash are not secure entropy.
    function pickWinner() external {
        uint256 idx = uint256(
            keccak256(abi.encodePacked(block.timestamp, blockhash(block.number - 1)))
        ) % players.length;
        payable(players[idx]).transfer(address(this).balance);
        delete players;
    }
}
