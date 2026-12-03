# Guardian Benchmark — SmartBugs-Curated

Scored by `scripts/benchmark.py` against the SB-Curated labels
(folder = category, `// <yes> <report> X` = vulnerable line).

- **RECALL** — of the known bugs, how many detection flagged (by category)
- **LOCALIZE** — flagged a line within ±4 of the annotated line
- **NOISE** — avg off-target categories flagged per contract (lower = cleaner)

## Baseline: detection only (Slither, zero LLM tokens) — 143 contracts

| Category | N | Recall | Localize | Noise |
|---|---:|---:|---:|---:|
| unchecked_low_level_calls | 52 | 100% | 100% | 1.27 |
| reentrancy | 31 | 94% | 94% | 1.29 |
| time_manipulation | 5 | 100% | 100% | 2.20 |
| other | 3 | 100% | 100% | 2.00 |
| access_control | 18 | 44% | 39% | 1.11 |
| bad_randomness | 8 | 38% | 38% | 1.50 |
| denial_of_service | 6 | 33% | 33% | 0.83 |
| arithmetic | 15 | 7% | 7% | 0.07 |
| front_running | 4 | 0% | 0% | 1.00 |
| short_addresses | 1 | 0% | 0% | 0.00 |
| **OVERALL** | **143** | **72%** | **71%** | **1.15** |

**Reading it:** strong on pattern bugs (unchecked calls, reentrancy, timestamp),
blind on reasoning bugs (arithmetic, front-running, much of access control) — which
is exactly what the LLM Logic-Audit stage is meant to add. Measure that lift with
`--mode full` on the weak categories.

## Full pipeline (LLM) — TODO
Run: `python scripts/benchmark.py --mode full --categories access_control,arithmetic,bad_randomness --resume`
