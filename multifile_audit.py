"""Multi-file audit — the SAME pipeline single-file runs, applied uniformly to
every uploaded contract so the results are consistent across files.

The number of files is CAPPED (MAX_FILES, default 5). Every file within the cap
gets the identical treatment: detection -> verify -> logic -> gatekeeper ->
live Foundry exploit (+ simulation) -> refactor. No per-file gating, so you never
get "this file got an exploit but that one didn't" inconsistency.

Budget behaviour (uniform, not per-file):
  * PRE-FLIGHT PROBE — one tiny LLM call. If the daily budget is dead we skip the
    LLM stages for ALL files equally (detection-only), never a subset.
  * SEVERITY TRIAGE  — only High/Medium findings reach the verifier (per-finding,
    so it doesn't make files inconsistent).
  * FAIL-OPEN        — a mid-run blip keeps the Slither finding as Unverified
    rather than dropping it (handled in VerificationAgent + Gatekeeper).
"""
import os
import json
import shutil

from multifile import detect
from VerificationAgent import run_verification_agent
from HumanLogicAgent import run_logic_audit_agent, get_groq_model as get_logic_model
from Gatekeeper import Gatekeeper
from llm_config import fast_model, max_retries

_HIGHMED = {"High", "Medium"}
_HIGHCRIT = {"High", "Critical"}
WORK_DIR = os.path.join("SmartAudit", "multifile_work")
MAX_FILES = int(os.getenv("MAX_FILES", "5"))


def _risk(findings):
    """Score a file: High worth 3, Medium 1 (noise ignored). Used only for ordering."""
    s = 0
    for f in findings:
        imp = f.get("impact")
        s += 3 if imp == "High" else 1 if imp == "Medium" else 0
    return s


def probe_llm(attempts=3):
    """Cheap pre-flight: is the LLM budget alive? Returns (ok, reason).

    Groq's per-day limit is a ROLLING window that fluctuates near the cap, so a
    single probe can catch a momentary 429 and wrongly declare the whole run dead.
    We retry a few times (short backoff) before concluding the budget is exhausted,
    and we probe BOTH pools — if either the fast (20b) or main (120b) model answers,
    the run proceeds (each stage fails open on its own pool anyway)."""
    import time
    from langchain_groq import ChatGroq
    from llm_config import main_model
    last = "unknown"
    for i in range(attempts):
        for mdl in (fast_model(), main_model()):
            try:
                ChatGroq(model_name=mdl, max_retries=0).invoke("ok")
                return True, "live"
            except Exception as e:
                msg = str(e)
                last = "daily budget exhausted" if "per day" in msg else \
                       "rate limited" if ("rate_limit" in msg or "429" in msg) else msg[:80]
        if i < attempts - 1:
            time.sleep(2)
    return False, last


def _verif_model():
    from langchain_groq import ChatGroq
    return ChatGroq(model_name=fast_model(), temperature=0, max_retries=max_retries(),
                    model_kwargs={"response_format": {"type": "json_object"}})


def _audit_one_file(name, findings, source_path, verif_model, sibling_sources=None):
    """Run the FULL pipeline for ONE file. Returns the rich per-file entry that
    the single-file dashboard sections already know how to render.

    sibling_sources = {basename: source} of the OTHER project files, so a linked
    contract's imports can be supplied to Foundry and the exploit actually runs."""
    safe = name.replace("/", "_").replace("\\", "_")
    fdir = os.path.join(WORK_DIR, safe)
    os.makedirs(fdir, exist_ok=True)
    slither_in = os.path.join(fdir, "slither.json")
    verified_out = os.path.join(fdir, "verified.json")
    logic_out = os.path.join(fdir, "logic.json")
    manual_dir = os.path.join(fdir, "manuals")

    src_text = open(source_path, encoding="utf-8").read() if os.path.exists(source_path) else ""
    raw_count = len(findings)

    # VERIFY (severity-triaged) --------------------------------------------------
    triaged = [f for f in findings if f.get("impact") in _HIGHMED]
    json.dump({"contract": name, "issues": triaged}, open(slither_in, "w"))
    verified = []
    if triaged:
        run_verification_agent(slither_in, verified_out, source_path, verif_model)
        Gatekeeper(source_path).validate_report(verified_out, is_logic=False)
        if os.path.exists(verified_out):
            verified = [v for v in json.load(open(verified_out)).get("verified_vulnerabilities", [])
                        if v.get("is_vulnerability")]

    # LOGIC ----------------------------------------------------------------------
    logic = []
    run_logic_audit_agent(logic_out, source_path, get_logic_model())
    Gatekeeper(source_path).validate_report(logic_out, is_logic=True)
    if os.path.exists(logic_out):
        logic = json.load(open(logic_out)).get("logic_vulnerabilities", [])

    # LIVE FOUNDRY + SIMULATION --------------------------------------------------
    from exploit_sim import build_simulation
    manuals = []
    has_high = any(v.get("true_impact") in _HIGHCRIT for v in verified) or \
               any(v.get("true_impact") in _HIGHCRIT for v in logic)
    if has_high and os.path.exists(verified_out):
        from ExploiterAgent import run_exploiter_agent, get_groq_model as get_exploit_model
        os.makedirs(manual_dir, exist_ok=True)
        run_exploiter_agent(logic_out, verified_out, source_path, manual_dir, get_exploit_model(),
                            extra_sources=sibling_sources or {})
        for f in sorted(os.listdir(manual_dir)):
            if f.endswith(".md"):
                txt = open(os.path.join(manual_dir, f), encoding="utf-8").read()
                confirmed = "STATUS:CONFIRMED" in txt
                title = f[:-3].replace("_", " ")
                manuals.append({"id": f, "title": title, "content": txt, "confirmed": confirmed,
                                "simulation": build_simulation(title, txt, src_text, confirmed)})

    # REFACTOR (fixed code) ------------------------------------------------------
    fixed_code = None
    if verified or logic:
        fp = os.path.join("SmartAudit", "fixed_contracts", f"Fixed_{os.path.basename(source_path)}")
        # Delete any stale fix from a previous run first, so if refactoring fails
        # (e.g. rate limit) we don't read an old file and mislabel it as this run's fix.
        if os.path.exists(fp):
            os.remove(fp)
        try:
            from RefactoringAgent import run_refactoring_agent, get_groq_model as get_refactor_model
            run_refactoring_agent(source_path, verified_out, logic_out, get_refactor_model())
            if os.path.exists(fp):
                fixed_code = open(fp, encoding="utf-8").read()
        except Exception as e:
            print(f"   refactor skipped for {name}: {e}")

    kept = len(verified) + len(logic)
    return {
        "verified": verified,
        "logic": logic,
        "manuals": manuals,
        "fixedCode": fixed_code,
        "original": src_text,
        "stats": {"raw": raw_count, "kept": kept, "dismissed": max(0, raw_count - kept)},
    }


def audit_multifile(target, mode="auto", deep=True, max_llm_files=None, **_ignored):
    """Audit every file (up to MAX_FILES) with the identical pipeline."""
    picked_mode, per_file = detect(target, mode)

    # Resolve on-disk paths for the LLM stages.
    src_paths = {}
    if isinstance(target, str) and os.path.isdir(target):
        for dp, _, fs in os.walk(target):
            for f in fs:
                if f.endswith(".sol"):
                    src_paths.setdefault(f, os.path.join(dp, f))
    elif isinstance(target, (list, tuple)):
        for p in target:
            src_paths[os.path.basename(p)] = p

    if os.path.isdir(WORK_DIR):
        shutil.rmtree(WORK_DIR, ignore_errors=True)

    # Order by risk (nicer display) and enforce the hard file cap.
    ranked = sorted(per_file.items(), key=lambda kv: _risk(kv[1]), reverse=True)
    capped = ranked[:MAX_FILES]
    dropped = [n for n, _ in ranked[MAX_FILES:]]

    llm_ok, reason = (probe_llm() if deep else (False, "detection-only requested"))
    verif_model = _verif_model() if llm_ok else None

    files_out = {}
    deep_count = 0
    for name, findings in capped:
        entry = {
            "file": name,
            "risk": _risk(findings),
            "slither": findings,          # every file, always
            "depth": "detection-only",
            "reason": None,
            "verified": None, "logic": None, "manuals": [], "fixedCode": None,
            "original": None, "stats": None,
        }
        if not llm_ok:
            entry["reason"] = reason
        elif name not in src_paths:
            entry["reason"] = "source path unresolved"
        else:
            # Give the exploiter the OTHER project files so linked imports resolve in Foundry.
            siblings = {}
            for bn, p in src_paths.items():
                if p != src_paths[name] and os.path.exists(p):
                    try:
                        siblings[bn] = open(p, encoding="utf-8").read()
                    except OSError:
                        pass
            rich = _audit_one_file(name, findings, src_paths[name], verif_model, sibling_sources=siblings)
            entry.update(depth="deep", **rich)
            deep_count += 1
        files_out[name] = entry

    exploits_confirmed = sum(1 for e in files_out.values() for m in (e.get("manuals") or []) if m.get("confirmed"))
    return {
        "mode": picked_mode,
        "llm_available": llm_ok,
        "llm_reason": reason,
        "files_deep": deep_count,
        "files_detection_only": len(files_out) - deep_count,
        "file_count": len(files_out),
        "exploits_confirmed": exploits_confirmed,
        "max_files": MAX_FILES,
        "dropped_files": dropped,
        "files": files_out,
    }
