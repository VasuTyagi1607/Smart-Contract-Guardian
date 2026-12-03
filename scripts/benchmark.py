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
    from VerificationAgent import run_verification_agent
    from HumanLogicAgent import run_logic_audit_agent, get_groq_model as logic_model
    from Gatekeeper import Gatekeeper
    from llm_config import fast_model, max_retries
    from langchain_groq import ChatGroq
    # Verification on the fast (20b) model — separate TPM pool, so it doesn't
    # contend with the 120b logic stage (which is what we're actually measuring).
    verif = ChatGroq(model_name=fast_model(), temperature=0, max_retries=max_retries(),
                     model_kwargs={"response_format": {"type": "json_object"}})

    base = os.path.join(_PROJECT, "SmartAudit", "outputs")
    os.makedirs(base, exist_ok=True)
    slither_out = os.path.join(base, "agent_processed_output.json")
    verified_out = os.path.join(base, "verified_slither_report.json")
    logic_out = os.path.join(base, "human_audit_report.json")
    for p in (verified_out, logic_out):
        if os.path.exists(p):
            os.remove(p)

    run_detective_agent(path, slither_out)
    run_verification_agent(slither_out, verified_out, path, verif)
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


def run_exploit_pipeline(path):
    """Run detection + the forge exploiter; return (detections, confirmed_bool).
    Exploitability = did forge prove at least one exploit for this contract."""
    dets = run_full_pipeline(path)   # runs detection, writes the output JSONs
    from ExploiterAgent import run_exploiter_agent, get_groq_model
    base = os.path.join(_PROJECT, "SmartAudit", "outputs")
    manual_dir = os.path.join(_PROJECT, "SmartAudit", "red_team_manuals")
    os.makedirs(manual_dir, exist_ok=True)
    for f in os.listdir(manual_dir):
        if f.endswith(".md"):
            os.remove(os.path.join(manual_dir, f))
    run_exploiter_agent(os.path.join(base, "human_audit_report.json"),
                        os.path.join(base, "verified_slither_report.json"),
                        path, manual_dir, get_groq_model())
    confirmed = any("STATUS:CONFIRMED" in open(os.path.join(manual_dir, f), encoding="utf-8").read()
                    for f in os.listdir(manual_dir) if f.endswith(".md"))
    return dets, confirmed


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
    ap.add_argument("--mode", choices=["slither", "full", "exploit"], default="slither")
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

    runner = {"slither": run_slither, "full": run_full_pipeline, "exploit": run_exploit_pipeline}[args.mode]
    exploit = args.mode == "exploit"
    print(f"Benchmarking {len(files)} contracts  [mode={args.mode}, window=±{args.window}]\n")
    # per-category tallies for precision/recall/F1
    cat = defaultdict(lambda: {"n": 0, "tp": 0, "fp": 0, "fn": 0, "loc": 0, "det": 0, "conf": 0})

    for i, path in enumerate(files, 1):
        true_cat, vlines = ground_truth(path)
        key = os.path.relpath(path, args.dataset)
        confirmed = None
        if args.resume and key in cache:
            entry = cache[key]
            if isinstance(entry, dict):
                dets = [(d["name"], d["lines"]) for d in entry["dets"]]; confirmed = entry.get("confirmed")
            else:
                dets = [(d["name"], d["lines"]) for d in entry]
        else:
            try:
                if exploit:
                    dets, confirmed = runner(path)
                else:
                    dets = runner(path)
            except Exception as e:
                print(f"  [{i}/{len(files)}] {key}: ERROR {e}")
                dets, confirmed = [], (False if exploit else None)
            cache[key] = ({"dets": [{"name": n, "lines": l} for n, l in dets], "confirmed": confirmed}
                          if exploit else [{"name": n, "lines": l} for n, l in dets])

        sc = score_contract(dets, true_cat, vlines, args.window)
        D = set(sc["detected_cats"])
        c = cat[true_cat]; c["n"] += 1
        if true_cat in D: c["tp"] += 1; c["det"] += 1
        else: c["fn"] += 1
        if sc["localized"]: c["loc"] += 1
        for d in D:                       # off-target detections = false positives for that class
            if d != true_cat: cat[d]["fp"] += 1
        if confirmed: c["conf"] += 1
        mark = ("✓" if sc["detected"] else "✗") + ("⌖" if sc["localized"] else " ")
        cf = ("💥" if confirmed else "·") if exploit else ""
        print(f"  [{i:3}/{len(files)}] {mark}{cf} {true_cat:24} {os.path.basename(path)}")

    json.dump(cache, open(cache_path, "w"), indent=2)

    # ---- report ----
    def f1(p, r):
        return 2 * p * r / (p + r) if (p + r) else 0
    head = f"{'CATEGORY':22} {'N':>3} {'RECALL':>7} {'PREC':>6} {'F1':>6} {'LOCAL':>6}" + (f" {'CONFIRM':>8}" if exploit else "")
    bar = "=" * len(head)
    print("\n" + bar + "\n" + head + "\n" + "-" * len(head))
    T = {"n": 0, "tp": 0, "fp": 0, "fn": 0, "loc": 0, "det": 0, "conf": 0}
    for name in sorted(cat):
        c = cat[name]
        for k in T: T[k] += c[k]
        r = c["tp"] / (c["tp"] + c["fn"]) if (c["tp"] + c["fn"]) else 0
        p = c["tp"] / (c["tp"] + c["fp"]) if (c["tp"] + c["fp"]) else 0
        loc = c["loc"] / c["n"] if c["n"] else 0
        row = f"{name:22} {c['n']:>3} {r*100:>6.0f}% {p*100:>5.0f}% {f1(p,r)*100:>5.0f}% {loc*100:>5.0f}%"
        if exploit:
            row += (f" {c['conf']/c['det']*100:>6.0f}% " if c["det"] else f" {'—':>7} ")
        print(row)
    R = T["tp"] / (T["tp"] + T["fn"]) if (T["tp"] + T["fn"]) else 0
    P = T["tp"] / (T["tp"] + T["fp"]) if (T["tp"] + T["fp"]) else 0
    LOC = T["loc"] / T["n"] if T["n"] else 0
    print("-" * len(head))
    row = f"{'OVERALL':22} {T['n']:>3} {R*100:>6.0f}% {P*100:>5.0f}% {f1(P,R)*100:>5.0f}% {LOC*100:>5.0f}%"
    if exploit:
        row += f" {T['conf']/T['det']*100:>6.0f}% " if T["det"] else f" {'—':>7} "
    print(row + "\n" + bar)
    print("\nRECALL = found the labelled class   PREC = flagged class was correct   F1 = harmonic mean")
    print(f"LOCAL  = flagged a line within ±{args.window} of the annotation" +
          ("\nCONFIRM= of contracts with a detected bug, forge PROVED the exploit" if exploit else ""))
    print(f"\ncached -> {cache_path}")


if __name__ == "__main__":
    main()
