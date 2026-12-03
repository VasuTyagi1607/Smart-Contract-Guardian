// SPDX-License-Identifier: MIT
pragma solidity ^0.8.0;

// A tiny helper library. Low-risk on its own — good for showing that triage
// sends nothing here to the LLM (risk = 0).
library SafeMathLib {
    function add(uint256 a, uint256 b) internal pure returns (uint256) {
        uint256 c = a + b;
        require(c >= a, "overflow");
        return c;
    }

    function sub(uint256 a, uint256 b) internal pure returns (uint256) {
        require(b <= a, "underflow");
        return a - b;
    }
}
