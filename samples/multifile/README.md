# Multi-file test samples

Two ready-to-drop sets for testing the unified upload (one page auto-detects
single vs multi, linked vs independent).

## 1. `project_bank/` — a LINKED project (tests PROJECT mode)

`Bank.sol` imports `SafeMathLib.sol` and inherits `Ownable.sol`. Because the
files cross-import, Auto detects **🔗 linked project** and resolves imports from
the entry contract.

Expected findings:
| File | Bug | Severity |
|------|-----|----------|
| Bank.sol | reentrancy (`withdraw` calls out before zeroing balance) | High |
| Ownable.sol | access control (`setOwner` has no `onlyOwner`) | cross-file |
| SafeMathLib.sol | low-risk helper | triage skips LLM (risk 0) |

Cross-file story: `setOwner` (Ownable) → `emergencyDrain` (Bank) is a
privilege-escalation path only visible when the project is analysed together.

## 2. `batch_independent/` — UNRELATED contracts (tests BATCH mode)

No imports between them, so Auto detects **📄 independent files** and audits each
on its own. Also mixes Solidity versions (0.8 + 0.4.24).

| File | Bug | Category |
|------|-----|----------|
| Escrow.sol | reentrancy | High |
| Lottery.sol | weak PRNG (block.timestamp / blockhash) | bad randomness |
| VulnToken.sol | integer overflow / tautology (0.4.24) | arithmetic |

## How to test in the UI

1. Open the app, click **Start Analysis** (or drop files).
2. **Single:** pick ONE `.sol` → full 6-agent audit (ring + guided sections).
3. **Multi:** pick MANY `.sol` (select all files in a set) → it hands off to the
   multi-file view. Choose **Detection ⚡** (free) or **Deep 🧠** (budget-rationed),
   then scan. Watch the depth badges and per-file findings.

Budget-smart to watch for in Deep mode: high-risk files (reentrancy, weak-prng)
get the LLM first; low-risk files and anything past the `max files` cap show
**detection-only** with a reason.
