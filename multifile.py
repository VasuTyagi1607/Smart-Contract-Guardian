"""Multi-file detection driver (the budget-free Slither half of multi-file support).

Two modes:
  * PROJECT  — a folder of interdependent contracts (imports / inheritance /
               libraries). Slither is pointed at the ENTRY contract(s); it
               resolves the imports and reports findings across every file.
               Findings stay tagged with the file they live in (slither_file).
  * BATCH    — several independent contracts. Each is analysed on its own and
               the results are returned per file.

Only Slither runs here (no LLM), so this is safe to run and test under any
budget. The LLM stages (verification/logic/exploit) are threaded on top later.
"""
import os
import re
from RunSlither import run_detective_agent

_IMPORT_RE = re.compile(r"""import\s+(?:[^"']*\s+from\s+)?["']([^"']+)["']""")


def list_sol_files(folder):
    """Every .sol file under a folder, recursively."""
    out = []
    for dp, _, fs in os.walk(folder):
        for f in sorted(fs):
            if f.endswith(".sol"):
                out.append(os.path.join(dp, f))
    return sorted(out)


def _imported_basenames(path):
    """Basenames this file imports via relative paths (./x.sol, ../lib/y.sol)."""
    try:
        with open(path, "r", encoding="utf-8") as f:
            src = f.read()
    except OSError:
        return set()
    return {os.path.basename(m) for m in _IMPORT_RE.findall(src) if m.endswith(".sol")}


def find_entry_points(files):
    """Entry contracts = files that nobody else imports. Those are the top of the
    dependency graph; analysing them pulls in everything they depend on. If the
    graph is cyclic / flat (nobody imports anybody), every file is an entry."""
    by_name = {os.path.basename(p): p for p in files}
    imported = set()
    for p in files:
        for bn in _imported_basenames(p):
            if bn in by_name:
                imported.add(bn)
    entries = [p for p in files if os.path.basename(p) not in imported]
    return entries or list(files)


def detect_project(folder, entry=None):
    """PROJECT mode: resolve imports from the entry contract(s), one Slither run
    each. Returns {filename: [issues]} merged across entries, de-duplicated."""
    files = list_sol_files(folder)
    if not files:
        return {}
    entries = [entry] if entry else find_entry_points(files)

    per_file = {}
    seen = set()  # (file, check, line) to dedupe findings reported via >1 entry
    for ep in entries:
        out = run_detective_agent(ep, None)
        for iss in out.get("issues", []):
            fn = iss.get("slither_file") or os.path.basename(ep)
            key = (fn, iss.get("check"), iss.get("slither_line"))
            if key in seen:
                continue
            seen.add(key)
            per_file.setdefault(fn, []).append(iss)
    return per_file


def detect_batch(files):
    """BATCH mode: each file analysed independently. Returns {filename: [issues]}."""
    per_file = {}
    for p in files:
        out = run_detective_agent(p, None)
        per_file[os.path.basename(p)] = out.get("issues", [])
    return per_file


def detect(target, mode="auto", entry=None):
    """Dispatch. target may be a folder (project/batch) or a list of files (batch).
    mode='auto': a folder with cross-imports -> project, else batch."""
    if isinstance(target, (list, tuple)):
        return "batch", detect_batch(list(target))

    files = list_sol_files(target)
    if mode == "project" or (mode == "auto" and _has_cross_imports(files)):
        return "project", detect_project(target, entry)
    return "batch", detect_batch(files)


def _has_cross_imports(files):
    by_name = {os.path.basename(p) for p in files}
    for p in files:
        if _imported_basenames(p) & by_name:
            return True
    return False
