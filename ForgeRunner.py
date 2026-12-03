"""Run LLM-generated Foundry exploits against the real target contract.

Writes the actual input contract to the lab's src/ and the generated test to
test/, then runs `forge test` in a sandbox (ffi disabled). Returns whether the
PoC compiled and whether the exploit assertions passed - i.e. real proof the
contract is exploitable, not just a written manual.
"""
import os
import re
import shutil
import subprocess

# Foundry installs here; make sure it's reachable regardless of how we launched.
_FOUNDRY_BIN = os.path.expanduser("~/.foundry/bin")
if os.path.isdir(_FOUNDRY_BIN) and _FOUNDRY_BIN not in os.environ.get("PATH", "").split(os.pathsep):
    os.environ["PATH"] = _FOUNDRY_BIN + os.pathsep + os.environ.get("PATH", "")

LAB_DIR = os.path.join(os.path.dirname(os.path.abspath(__file__)), "forge_lab")
FORGE_STD = os.path.join(LAB_DIR, "lib", "forge-std", "src")

# The path the generated test must use to reach the target.
TARGET_IMPORT = "../src/Target.sol"

_RUN_TOML = (
    "[profile.default]\n"
    'src = "src"\n'
    'test = "test"\n'
    "ffi = false\n"
    "fs_permissions = []\n"
    "optimizer = false\n"
    'remappings = ["forge-std/=' + FORGE_STD + '/"]\n'
)


_FORGE_STD_URL = "https://github.com/foundry-rs/forge-std/archive/refs/tags/v1.9.4.tar.gz"


def ensure_forge_std() -> None:
    """Vendor forge-std on first use so the repo doesn't have to commit it
    (forge_lab/ is gitignored). No-op if already present."""
    if os.path.isfile(os.path.join(FORGE_STD, "Test.sol")):
        return
    import io, tarfile, urllib.request
    dest = os.path.join(LAB_DIR, "lib", "forge-std")
    os.makedirs(dest, exist_ok=True)
    with urllib.request.urlopen(_FORGE_STD_URL, timeout=60) as r:
        data = r.read()
    with tarfile.open(fileobj=io.BytesIO(data), mode="r:gz") as tar:
        for m in tar.getmembers():
            parts = m.name.split("/", 1)
            if len(parts) == 2 and parts[1]:
                m.name = parts[1]
                tar.extract(m, dest)


def _ensure_run_lab(run_id: str) -> str:
    """An isolated forge project (own src/test/out) so targets run in parallel
    without racing on a shared build cache."""
    ensure_forge_std()
    d = os.path.join(LAB_DIR, "runs", str(run_id))
    os.makedirs(os.path.join(d, "src"), exist_ok=True)
    os.makedirs(os.path.join(d, "test"), exist_ok=True)
    with open(os.path.join(d, "foundry.toml"), "w", encoding="utf-8") as f:
        f.write(_RUN_TOML)
    return d


def forge_available() -> bool:
    return shutil.which("forge") is not None


def forge_verify_enabled() -> bool:
    """Master toggle. Set FORGE_VERIFY=false in .env to skip live execution
    (manuals only) for a much faster audit."""
    return os.getenv("FORGE_VERIFY", "true").strip().lower() not in ("false", "0", "no", "off")


def pragma_supports_forge(source: str) -> bool:
    """forge-std requires solc >= 0.6.2. Contracts on 0.4.x / 0.5.x can't be
    tested with it, so we skip live execution and fall back to a manual."""
    m = re.search(r"pragma\s+solidity\s+[^0-9]*(\d+)\.(\d+)", source or "")
    if not m:
        return True  # unknown - let forge try
    return (int(m.group(1)), int(m.group(2))) >= (0, 6)


_IMPORT_RE = re.compile(r'''(import\s+(?:\{[^}]*\}\s+from\s+)?["'])([^"']+)(["'])''')


def _flatten_imports(source: str) -> str:
    """Rewrite every import path to ./<basename> so a flat src/ dir resolves them."""
    return _IMPORT_RE.sub(lambda m: m.group(1) + "./" + os.path.basename(m.group(2)) + m.group(3), source)


def unresolvable_imports(source: str, available) -> list:
    """Imports we CANNOT satisfy in the lab: non-relative ones (OpenZeppelin, forge-std)
    or relative ones whose file we weren't given. `available` = set of sibling basenames."""
    avail = set(available or ())
    bad = []
    for m in _IMPORT_RE.finditer(source):
        path = m.group(2)
        base = os.path.basename(path)
        if not path.startswith(".") or base not in avail:
            bad.append(path)
    return bad


def has_external_imports(source: str) -> bool:
    """True if the contract pulls in other files (OpenZeppelin, ./Other.sol...).

    Such contracts aren't self-contained, so we skip execution (single-file scope).
    """
    for m in re.finditer(r'^\s*import\s+[^;]+;', source, re.MULTILINE):
        return True
    return False


def contract_names(source: str):
    return re.findall(r'\bcontract\s+([A-Za-z_]\w*)', source)


def run_exploit(target_source: str, test_source: str, run_id: str = "0", timeout: int = 150,
                extra_sources: dict = None) -> dict:
    """Write target (+ any sibling imports) + test into an isolated lab and run forge.

    `extra_sources` = {basename: source} for files the target imports (project mode),
    so linked contracts (Bank importing Ownable/SafeMathLib) compile and run for real.

    Returns {compiled, passed, output}.
      - compiled=False -> the PoC didn't even build (syntax / API mismatch)
      - compiled=True, passed=False -> it built but the exploit assertion failed
      - passed=True -> exploit confirmed
    """
    lab = _ensure_run_lab(run_id)
    extra_sources = extra_sources or {}
    tgt = _flatten_imports(target_source) if extra_sources else target_source
    with open(os.path.join(lab, "src", "Target.sol"), "w", encoding="utf-8") as f:
        f.write(tgt)
    # Drop every sibling import flat into src/ so ./<basename> resolves.
    for base, content in extra_sources.items():
        with open(os.path.join(lab, "src", os.path.basename(base)), "w", encoding="utf-8") as f:
            f.write(_flatten_imports(content))
    with open(os.path.join(lab, "test", "Exploit.t.sol"), "w", encoding="utf-8") as f:
        f.write(test_source)

    try:
        proc = subprocess.run(
            ["forge", "test", "--match-path", "test/Exploit.t.sol", "-vv"],
            cwd=lab, capture_output=True, text=True, timeout=timeout,
            env={**os.environ, "NO_COLOR": "1", "FOUNDRY_FFI": "false"},
        )
        out = (proc.stdout or "") + (proc.stderr or "")
        passed = proc.returncode == 0 and "[PASS]" in out
        # A compile failure shows up as "Compiler run failed" / "Error (".
        compiled = "Compiler run failed" not in out and not re.search(r'Error \(\d+\)', out) \
            and "unresolved import" not in out.lower()
        return {"compiled": compiled, "passed": passed, "output": out[-6000:]}
    except subprocess.TimeoutExpired:
        return {"compiled": False, "passed": False, "output": f"forge test timed out after {timeout}s"}
    except Exception as e:
        return {"compiled": False, "passed": False, "output": f"forge run error: {e}"}
