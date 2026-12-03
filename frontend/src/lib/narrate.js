// Translate raw pipeline logs into a human, cinematic event stream.
// Each rule maps a log line to a friendly story beat. Unmatched lines (dev noise
// like "Reading source code", "Using Model") are dropped on purpose.

const RULES = [
    [/Detected Solidity version: ([\d.]+)/, (m) => ({ icon: 'cpu', tone: 'dim', title: `Compiler locked to Solidity ${m[1]}` })],
    [/Running command: slither/, () => ({ icon: 'search', tone: 'info', title: 'Detective sweeping the bytecode…' })],
    [/Found (\d+) potential issues/, (m) => ({ icon: 'search', tone: 'info', title: `Detective flagged ${m[1]} suspicious patterns` })],
    [/Slither Failed/, () => ({ icon: 'x', tone: 'warn', title: 'Static scan failed' })],

    [/Starting BATCH verification of (\d+) issues/, (m) => ({ icon: 'brain', tone: 'info', title: `Verifier cross-examining ${m[1]} findings…` })],
    [/Batch (\d+)\/(\d+) complete/, (m) => ({ icon: 'check', tone: 'dim', title: `Verifier cleared batch ${m[1]} of ${m[2]}` })],
    [/Batch \d+\/\d+ Failed/, () => ({ icon: 'x', tone: 'warn', title: 'A verification batch errored (skipped)' })],

    [/deep logic analysis/, () => ({ icon: 'brain', tone: 'info', title: 'Logic Auditor reasoning through four lenses…' })],
    [/Logic audit complete\. Found (\d+)/, (m) => ({ icon: 'brain', tone: +m[1] ? 'crit' : 'dim', title: `Logic Auditor uncovered ${m[1]} deep logic bug${m[1] === '1' ? '' : 's'}` })],

    [/Gatekeeper: Validating/, () => ({ icon: 'shield', tone: 'info', title: 'Gatekeeper verifying every claim against the source…' })],
    [/Rejected Hallucination: (.+?)\.\.\./, (m) => ({ icon: 'ban', tone: 'warn', title: `Gatekeeper blocked a hallucinated “${m[1]}”` })],

    [/Running Refactoring Agent|Applying (\d+) fixes/, (m) => ({ icon: 'wrench', tone: 'info', title: m[1] ? `Auto-Fixer patching ${m[1]} issue${m[1] === '1' ? '' : 's'}…` : 'Auto-Fixer rewriting the contract…' })],
    [/RUNNING exploits with forge/, () => ({ icon: 'swords', tone: 'crit', title: 'Red Team arming live Foundry exploits ⚔️' })],
    [/manuals only/, () => ({ icon: 'swords', tone: 'info', title: 'Red Team drafting exploit playbooks' })],
    [/Analyzing Vector: (.+?)\.\.\./, (m) => ({ icon: 'crosshair', tone: 'info', title: `Weaponizing: ${m[1]}` })],
    [/Writing exploit for .*attempt (\d+)\/(\d+)/, (m) => ({ icon: 'swords', tone: 'mag', title: `Writing a Foundry exploit (attempt ${m[1]} of ${m[2]})…` })],
    [/Compiling & running the exploit in Foundry/, () => ({ icon: 'loader', tone: 'dim', title: 'Compiling & running the exploit in Foundry…' })],
    [/\(attempt (\d+)\/\d+\) compiled=True passed=False/, (m) => ({ icon: 'loader', tone: 'warn', title: `Compiled, but the drain didn’t assert — repairing…` })],
    [/\(attempt (\d+)\/\d+\) compiled=False/, (m) => ({ icon: 'loader', tone: 'dim', title: `Exploit didn’t compile — rewriting (try ${m[1]})…` })],
    [/repaired on attempt \d+.*PASSED|\[CONFIRMED\]/, () => ({ icon: 'boom', tone: 'ok', title: '💥 EXPLOIT CONFIRMED — proven against the real contract', big: true })],
    [/\[UNCONFIRMED\]/, () => ({ icon: 'swords', tone: 'warn', title: 'Exploit unconfirmed — kept as a manual' })],
    [/\[NOT EXECUTED\]/, () => ({ icon: 'swords', tone: 'dim', title: 'Exploit not run (old pragma / imports) — manual written' })],
    [/Fixed contract saved/, () => ({ icon: 'wrench', tone: 'ok', title: 'Hardened contract generated 🛠️' })],

    [/Generating PDF|PDF saved/, () => ({ icon: 'file', tone: 'info', title: 'Compiling the audit report…' })],
    [/AUDIT PIPELINE FINISHED in ([\d.]+)/, (m) => ({ icon: 'trophy', tone: 'ok', title: `Audit complete in ${Math.round(+m[1])}s`, big: true })],

    [/Rate limit|429/, () => ({ icon: 'clock', tone: 'warn', title: 'Model rate-limit hit — backing off and retrying…' })],
    [/CRITICAL ERROR|Could not read/, () => ({ icon: 'x', tone: 'warn', title: 'Pipeline error — see details' })],
];

export function narrate(lines) {
    const out = [];
    for (const l of lines || []) {
        for (const [re, fn] of RULES) {
            const m = re.exec(l.text);
            if (m) { out.push({ id: l.i, t: l.t, ...fn(m) }); break; }
        }
    }
    return out;
}
