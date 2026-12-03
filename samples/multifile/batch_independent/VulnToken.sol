pragma solidity ^0.4.24;

// Independent contract #2 — INTEGER OVERFLOW (classic 0.4.x arithmetic bug).
// No SafeMath; unchecked math on an old compiler. Also shows the pipeline
// handles mixed Solidity versions across a batch.
contract VulnToken {
    mapping(address => uint256) public balanceOf;

    function VulnToken(uint256 initial) public {
        balanceOf[msg.sender] = initial;
    }

    // BUG (arithmetic): subtraction can underflow, addition can overflow.
    function transfer(address to, uint256 value) public returns (bool) {
        require(balanceOf[msg.sender] - value >= 0);   // always true -> underflow
        balanceOf[msg.sender] -= value;
        balanceOf[to] += value;
        return true;
    }
}
