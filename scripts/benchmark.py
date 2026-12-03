#!/usr/bin/env python3
"""
Guardian detection benchmark against SmartBugs-Curated.

The dataset is labelled two ways:
  - folder name            -> the vulnerability CATEGORY
  - `// <yes> <report> X`  -> the vulnerable LINE(s)

This scores how well the detection stage finds the known bugs:
  - per-category RECALL      (did we flag the right class in that contract?)
  - LINE LOCALIZATION         (did a flagged line land on/near the annotation?)
  - NOISE                     (avg off-target categories flagged per contract)

Default mode is `slither` (deterministic, zero LLM tokens) so you can run the
full 143 for free. `--mode full` runs the whole pipeline (costs LLM tokens);
use it on a sample. Results are cached per contract so runs resume.

Usage:
  python scripts/benchmark.py                        # slither, all contracts
  python scripts/benchmark.py --limit 20             # quick sample
  python scripts/benchmark.py --categories reentrancy,access_control
  python scripts/benchmark.py --mode full --limit 10 # LLM pipeline on 10
"""
import argparse
import json
import os
import re
import subprocess
import sys
from collections import defaultdict

_BIN = os.path.dirname(sys.executable)
if _BIN not in os.environ.get("PATH", "").split(os.pathsep):
    os.environ["PATH"] = _BIN + os.pathsep + os.environ.get("PATH", "")

# make the project's agent modules importable (this script lives in scripts/)
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

DEFAULT_DATASET = os.path.expanduser("~/Downloads/dataset")
RESULTS_DIR = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "data", "eval")

# Slither detector / finding -> SmartBugs category
CATEGORY_RULES = [
    (r"reentrancy", "reentrancy"),
    (r"tx-origin|suicidal|arbitrary-send|unprotected|incorrect-modifier|controlled-delegatecall|access.?control|only.?owner", "access_control"),
    (r"unchecked-(lowlevel|send|transfer|call)|low-level-calls|mishandled|unused-return", "unchecked_low_level_calls"),
    (r"weak-prng|bad.?randomness|blockhash", "bad_randomness"),
    (r"timestamp|time.?manipulation", "time_manipulation"),
    (r"divide-before-multiply|tautolog|overflow|underflow|arithmetic", "arithmetic"),
    (r"calls-loop|locked-ether|costly|denial|dos", "denial_of_service"),
    (r"front.?running", "front_running"),
    (r"short.?address", "short_addresses"),
    (r"uninitialized", "other"),
]


def to_category(name):
    n = (name or "").lower()
    for pat, cat in CATEGORY_RULES:
        if re.search(pat, n):
            return cat
    return None


def ground_truth(path):
    """Return (category, set_of_vulnerable_lines) from the SB-curated labels."""
    lines = open(path, encoding="utf-8", errors="ignore").read().splitlines()
    cat = os.path.basename(os.path.dirname(path))
    vuln_lines = set()
    for i, ln in enumerate(lines, 1):
        if "<yes> <report>" in ln:
            # the annotation sits on/above the vulnerable statement
            vuln_lines.add(i)
            vuln_lines.add(i + 1)
    return cat, vuln_lines


def pragma_version(src):
    m = re.search(r"pragma solidity\s+[^;]*?(\d+\.\d+\.\d+)", src)
    if m:
        return m.group(1)
    m = re.search(r"pragma solidity\s+\D*(\d+)\.(\d+)", src)
    return f"{m.group(1)}.{m.group(2)}.0" if m else None


def set_solc(version):
    if not version:
        return
    subprocess.run(["solc-select", "install", version], capture_output=True, text=True)
    subprocess.run(["solc-select", "use", version], capture_output=True, text=True)


def run_slither(path):
    """Return list of (check_name, [line_numbers]) from Slither's JSON."""
    src = open(path, encoding="utf-8", errors="ignore").read()
    set_solc(pragma_version(src))
    proc = subprocess.run(["slither", path, "--json", "-"], capture_output=True, text=True,
                          env={**os.environ, "NO_COLOR": "1"})
    raw = proc.stdout or proc.stderr or ""
    s, e = raw.find("{"), raw.rfind("}")
    if s == -1:
        return []
    try:
        data = json.loads(raw[s:e + 1])
    except json.JSONDecodeError:
        return []
    out = []
    for d in data.get("results", {}).get("detectors", []):
        lines = []
        for el in d.get("elements", []):
            lines += (el.get("source_mapping", {}) or {}).get("lines", []) or []
        out.append((d.get("check"), sorted(set(lines))))
    return out


_PROJECT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


def run_full_pipeline(path):
    """Run only the DETECTION stages (detective + verifier + logic + gatekeeper) —
    no refactor/exploiter/report — and return (check/title, [lines]) detections."""
    from dotenv import load_dotenv
    load_dotenv(os.path.join(_PROJECT, ".env"))
    from RunSlither import run_detective_agent
    from VerificationAgent import run_verification_agent, get_groq_model as verif_model
    from HumanLogicAgent import run_logic_audit_agent, get_groq_model as logic_model
    from Gatekeeper import Gatekeeper

    base = os.path.join(_PROJECT, "SmartAudit", "outputs")
    os.makedirs(base, exist_ok=True)
    slither_out = os.path.join(base, "agent_processed_output.json")
    verified_out = os.path.join(base, "verified_slither_report.json")
    logic_out = os.path.join(base, "human_audit_report.json")
    for p in (verified_out, logic_out):
        if os.path.exists(p):
            os.remove(p)

    run_detective_agent(path, slither_out)
    run_verification_agent(slither_out, verified_out, path, verif_model())
    run_logic_audit_agent(logic_out, path, logic_model())
    gk = Gatekeeper(path)
    gk.validate_report(verified_out, is_logic=False)
    gk.validate_report(logic_out, is_logic=True)

    out = []
    sl = json.load(open(verified_out)) if os.path.exists(verified_out) else {}
    for v in sl.get("verified_vulnerabilities", []):
        if v.get("is_vulnerability"):
            out.append((v.get("original_check"), [v.get("line_number")] if isinstance(v.get("line_number"), int) else []))
    lg = json.load(open(logic_out)) if os.path.exists(logic_out) else {}
    for v in lg.get("logic_vulnerabilities", []):
        out.append((v.get("title"), [v.get("line_number")] if isinstance(v.get("line_number"), int) else []))
    return out


def score_contract(detections, true_cat, vuln_lines, window):
    detected_cats = set()
    hit_lines = []
    for name, lines in detections:
        c = to_category(name)
        if c:
            detected_cats.add(c)
            if c == true_cat:
                hit_lines += lines
    detected = true_cat in detected_cats
    localized = detected and any(any(abs(l - v) <= window for v in vuln_lines) for l in hit_lines if l)
    noise = len([c for c in detected_cats if c != true_cat])
    return {"detected": detected, "localized": localized, "noise": noise,
            "detected_cats": sorted(detected_cats)}


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--dataset", default=DEFAULT_DATASET)
    ap.add_argument("--mode", choices=["slither", "full"], default="slither")
    ap.add_argument("--limit", type=int, default=0)
    ap.add_argument("--categories", default="")
    ap.add_argument("--window", type=int, default=4)
    ap.add_argument("--resume", action="store_true", help="reuse cached per-contract results")
    args = ap.parse_args()

    cats = set(c.strip() for c in args.categories.split(",") if c.strip())
    files = []
    for dp, _, fs in os.walk(args.dataset):
        for f in sorted(fs):
            if f.endswith(".sol"):
                cat = os.path.basename(dp)
                if not cats or cat in cats:
                    files.append(os.path.join(dp, f))
    files.sort()
    if args.limit:
        files = files[:args.limit]

    os.makedirs(RESULTS_DIR, exist_ok=True)
    cache_path = os.path.join(RESULTS_DIR, f"benchmark_{args.mode}.json")
    cache = json.load(open(cache_path)) if (args.resume and os.path.exists(cache_path)) else {}

    runner = run_slither if args.mode == "slither" else run_full_pipeline
    print(f"Benchmarking {len(files)} contracts  [mode={args.mode}, window=±{args.window}]\n")
    per_cat = defaultdict(lambda: {"n": 0, "detected": 0, "localized": 0, "noise": 0})

    for i, path in enumerate(files, 1):
        true_cat, vlines = ground_truth(path)
        key = os.path.relpath(path, args.dataset)
        if args.resume and key in cache:
            dets = [(d["name"], d["lines"]) for d in cache[key]]
        else:
            try:
                dets = runner(path)
            except Exception as e:
                print(f"  [{i}/{len(files)}] {key}: ERROR {e}")
                dets = []
            cache[key] = [{"name": n, "lines": l} for n, l in dets]
        sc = score_contract(dets, true_cat, vlines, args.window)
        pc = per_cat[true_cat]
        pc["n"] += 1
        pc["detected"] += sc["detected"]
        pc["localized"] += sc["localized"]
        pc["noise"] += sc["noise"]
        flag = "✓" if sc["detected"] else "✗"
        loc = "⌖" if sc["localized"] else " "
        print(f"  [{i:3}/{len(files)}] {flag}{loc} {true_cat:24} {os.path.basename(path)}")

    json.dump(cache, open(cache_path, "w"), indent=2)

    # ---- report ----
    print("\n" + "=" * 68)
    print(f"{'CATEGORY':24} {'N':>4} {'RECALL':>8} {'LOCALIZE':>9} {'NOISE':>7}")
    print("-" * 68)
    tot = {"n": 0, "detected": 0, "localized": 0, "noise": 0}
    for cat in sorted(per_cat):
        pc = per_cat[cat]
        n = pc["n"] or 1
        for k in tot:
            tot[k] += pc[k] if k != "n" else pc["n"]
        print(f"{cat:24} {pc['n']:>4} {pc['detected']/n*100:>7.0f}% {pc['localized']/n*100:>8.0f}% {pc['noise']/n:>7.2f}")
    n = tot["n"] or 1
    print("-" * 68)
    print(f"{'OVERALL':24} {tot['n']:>4} {tot['detected']/n*100:>7.0f}% {tot['localized']/n*100:>8.0f}% {tot['noise']/n:>7.2f}")
    print("=" * 68)
    print(f"\nRECALL   = of the known bugs, how many did detection flag (by category)")
    print(f"LOCALIZE = flagged a line within ±{args.window} of the annotated line")
    print(f"NOISE    = avg off-target categories flagged per contract (lower = cleaner)")
    print(f"\ncached -> {cache_path}")


if __name__ == "__main__":
    main()
