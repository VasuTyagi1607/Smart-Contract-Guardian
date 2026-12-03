import json
import re
import os
import sys
import subprocess
import shutil

# slither / solc-select / solc live next to the Python interpreter (venv/bin).
# Ensure that directory is on PATH so the subprocess calls resolve even when the
# server is launched via an absolute path (e.g. ./venv/bin/uvicorn) without the
# venv being "activated".
_BIN_DIR = os.path.dirname(sys.executable)
if _BIN_DIR and _BIN_DIR not in os.environ.get("PATH", "").split(os.pathsep):
    os.environ["PATH"] = _BIN_DIR + os.pathsep + os.environ.get("PATH", "")

def get_pragma_version(contract_path: str) -> str:
    """Extracts the solidity version from the pragma string."""
    try:
        with open(contract_path, "r", encoding="utf-8") as f:
            content = f.read()
        match = re.search(r'pragma solidity\s+([^;]+);', content)
        if match:
            version_str = match.group(1).strip()
            version_match = re.search(r'(\d+\.\d+\.\d+)', version_str)
            if version_match:
                return version_match.group(1)
    except Exception as e:
        print(f"⚠️ Error reading pragma: {e}")
    return None

def manage_solc_version(target_version: str):
    """Uses 'solc-select' to install and set the correct compiler version."""
    if not target_version:
        print("⚠️ No pragma version found. Using system default.")
        return

    print(f"🔧 Detected Solidity version: {target_version}")
    try:
        subprocess.run(["solc-select", "install", target_version], check=True, stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True)
        subprocess.run(["solc-select", "use", target_version], check=True, stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True)
        print(f"   ✅ Successfully switched to solc {target_version}")
    except subprocess.CalledProcessError as e:
        print(f"   ⚠️ Failed to set solc version {target_version}. Slither might fail.")
    except FileNotFoundError:
        print("   ⚠️ 'solc-select' tool not found. Please ensure it is installed.")

def clean_and_parse_json(raw_output: str) -> dict:
    if not raw_output: return {}
    try:
        start, end = raw_output.find('{'), raw_output.rfind('}')
        if start == -1 or end == -1: return {}
        return json.loads(raw_output[start: end + 1])
    except json.JSONDecodeError:
        return {}

def run_detective_agent(contract_path: str, output_json_path: str = None) -> dict:
    """
    Analyzes a Solidity contract using Slither.
    ARGS:
      output_json_path: Optional custom path to save the JSON output. 
                        If None, defaults to 'agent_processed_output.json'.
    """
    manage_solc_version(get_pragma_version(contract_path))
    
    command = ['slither', contract_path, '--json', '-']
    print(f"Running command: {' '.join(command)}")

    try:
        env = os.environ.copy()
        env["NO_COLOR"] = "1"
        result = subprocess.run(command, capture_output=True, text=True, check=True, env=env)
        slither_output = clean_and_parse_json(result.stdout)
    except subprocess.CalledProcessError as e:
        print("Slither finished with exit code (findings likely detected).")
        slither_output = clean_and_parse_json(e.stdout or "")
        if "results" not in slither_output:
            blob = (e.stderr or "") + (e.stdout or "")
            # Most common single-file failure: the contract imports other files that
            # weren't uploaded, so solc can't compile it. Give a clear, actionable message.
            try:
                src = open(contract_path, encoding="utf-8").read()
            except OSError:
                src = ""
            imports = re.findall(r'import\s+(?:[^;]*\s+from\s+)?["\']([^"\']+)["\']', src)
            if imports and ("not found" in blob.lower() or "source" in blob.lower()
                            or "import" in blob.lower() or not blob.strip()):
                return {"contract": os.path.basename(contract_path),
                        "error": ("This contract imports other files (" + ", ".join(imports[:3]) +
                                  "). Upload the whole project together — drag the folder or select all "
                                  "the .sol files at once — so the imports can be resolved.")}
            return {"contract": os.path.basename(contract_path), "error": blob.strip() or "Unknown error"}
    except Exception as e:
        return {"contract": os.path.basename(contract_path), "error": str(e)}

    # Format Results. Keep Slither's own line number (from its source mapping) —
    # Slither has already localised the finding, so this is the authoritative line
    # and the recall floor: later LLM stages may refine it, never lose it.
    def _primary_loc(finding):
        """Return (filename_short, first_line) for the finding's primary element.
        In a multi-file project each finding is anchored to the file it lives in."""
        for el in finding.get("elements", []) or []:
            sm = el.get("source_mapping") or {}
            lines = sm.get("lines") or []
            if lines:
                fn = sm.get("filename_short") or sm.get("filename_relative") or ""
                return (os.path.basename(fn) or None), min(lines)
        return None, None

    issues = []
    for f in slither_output.get("results", {}).get("detectors", []):
        fname, line = _primary_loc(f)
        issues.append({
            "check": f.get("check"),
            "description": f.get("description", "").strip(),
            "impact": f.get("impact"),
            "confidence": f.get("confidence"),
            "slither_line": line,
            "slither_file": fname,
        })

    agent_output = {"contract": os.path.basename(contract_path), "issues": issues}

    # --- DYNAMIC SAVE PATH LOGIC ---
    if output_json_path:
        final_path = output_json_path
    else:
        # Default fallback
        output_dir = os.path.join("SmartAudit", "outputs")
        final_path = os.path.join(output_dir, "agent_processed_output.json")

    os.makedirs(os.path.dirname(final_path), exist_ok=True)
    with open(final_path, "w", encoding="utf-8") as f:
        json.dump(agent_output, f, indent=2)
        print(f"Slither JSON saved to: {final_path}")

    return agent_output