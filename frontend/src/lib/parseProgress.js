// Turn the raw pipeline log stream into structured, live UI state.

const count = (text, re) => (text.match(re) || []).length;
const grab = (text, re) => { const m = re.exec(text); return m ? m[1] : null; };

export function parseProgress(lines, status) {
    const text = (lines || []).map((l) => l.text).join('\n');
    const has = (re) => re.test(text);
    const finished = status === 'completed' || has(/AUDIT PIPELINE FINISHED/);
    const errored = status === 'error';

    const issues = grab(text, /Found (\d+) potential issues/);
    const logicFound = grab(text, /Logic audit complete\. Found (\d+)/);
    const rejected = count(text, /Rejected Hallucination/g);
    const confirmed = count(text, /\[CONFIRMED\]/g);
    const unconfirmed = count(text, /\[UNCONFIRMED\]/g);
    const notExec = count(text, /\[NOT EXECUTED\]/g);
    const solc = grab(text, /Detected Solidity version: ([\d.]+)/);

    // phase markers
    const p1 = has(/\[Phase 1\]/) || has(/Detective Agent/);
    const p1done = has(/Found \d+ potential issues/) || has(/Slither Failed/);
    const p23 = has(/\[Phase 2 & 3\]/) || has(/BATCH verification/) || has(/deep logic analysis/);
    const gk = has(/Gatekeeper: Validating/);
    const p45 = has(/\[Phase 4 & 5\]/) || has(/Exploiter Agent/) || has(/Refactoring Agent/);
    const p6 = has(/\[Phase 6\]/) || has(/Generating Official Audit/) || has(/Generating PDF/);

    const forgeMode = has(/RUNNING exploits with forge/);
    const manualsOnly = has(/manuals only/);

    // Independent completion of the two parallel stages, so the pipeline visibly
    // "travels" instead of both spinning together until the gatekeeper starts.
    const batchTotal = +grab(text, /in (\d+) batch\(es\)/) || 0;
    const batchDone = count(text, /Batch \d+\/\d+ (?:complete|unavailable)/g);
    const verifyDone = (batchTotal > 0 && batchDone >= batchTotal) || gk || p45;
    const logicDone = has(/Logic audit complete/) || gk || p45;

    const st = (started, done) => {
        if (errored) return started && !done ? 'error' : (done ? 'done' : 'pending');
        if (finished || done) return 'done';
        if (started) return 'active';
        return 'pending';
    };

    const stages = [
        { key: 'detective', label: 'Detective', sub: issues ? `${issues} issues flagged` : (solc ? `solc ${solc}` : 'Slither static scan'), status: st(p1, p1done || p23) },
        { key: 'verify', label: 'Verifier', sub: batchTotal ? `batch ${Math.min(batchDone, batchTotal)}/${batchTotal}` : 'Filtering false positives', status: st(p23, verifyDone) },
        { key: 'logic', label: 'Logic Auditor', sub: logicFound ? `${logicFound} logic bugs` : 'Four-lens reasoning', status: st(p23, logicDone) },
        { key: 'gatekeeper', label: 'Gatekeeper', sub: rejected ? `${rejected} rejected` : 'Validating citations', status: st(gk, p45) },
        { key: 'redteam', label: 'Red Team', sub: forgeMode ? 'Running forge exploits' : (manualsOnly ? 'Writing manuals' : (confirmed ? `${confirmed} confirmed` : 'Exploiting')), status: st(p45, p6) },
        { key: 'report', label: 'Report', sub: 'PDF + auto-fix', status: st(p6, finished) },
    ];

    const doneCount = stages.filter((s) => s.status === 'done').length;
    // Give the currently-active stage fractional credit so the ring keeps moving
    // during long, quiet phases (esp. Red Team running forge for ~30s).
    const activeStage = stages.find((s) => s.status === 'active');
    const forgeSteps = count(text, /Compiling & running the exploit in Foundry/g) + count(text, /Writing a Foundry exploit|Writing exploit for/g);
    let frac = 0;
    if (activeStage && !finished) {
        frac = activeStage.key === 'redteam'
            ? Math.min(0.9, 0.15 + forgeSteps * 0.12 + count(text, /\[CONFIRMED\]/g) * 0.12)
            : 0.45;
    }
    const pct = finished ? 100 : Math.min(99, Math.round(((doneCount + frac) / stages.length) * 100));

    // Current vector being exploited (nice headline during the slow phase).
    const vectors = [...text.matchAll(/Analyzing Vector: (.+?)\.\.\./g)].map((m) => m[1]);
    const attempts = [...text.matchAll(/\(attempt (\d+)\/(\d+)\) compiled=(\w+) passed=(\w+)/g)];
    const rejectedList = [...new Set([...text.matchAll(/Rejected Hallucination: (.+?)\.\.\./g)].map((m) => m[1].trim()))];

    return {
        finished, errored, forgeMode, manualsOnly,
        stages, pct,
        stats: {
            issues: issues ? +issues : 0,
            logic: logicFound ? +logicFound : 0,
            rejected, confirmed, unconfirmed, notExec,
        },
        currentVector: vectors.length ? vectors[vectors.length - 1] : null,
        lastAttempt: attempts.length ? attempts[attempts.length - 1] : null,
        rejectedList,
    };
}

// Classify a raw log line for terminal styling.
export function classifyLine(t) {
    if (/\[CONFIRMED\]|PASSED|SUCCESS|✅|Fixed contract saved|FINISHED/.test(t)) return 'ok';
    if (/Rejected|UNCONFIRMED|Failed|❌|ERROR|429|CRITICAL/.test(t)) return 'warn';
    if (/\[Phase|Gatekeeper|Exploiter Agent|Refactoring Agent|Detective Agent|Analyzing Vector/.test(t)) return 'phase';
    if (/attempt \d+\/\d+|Batch \d+\/\d+|Running command|solc/.test(t)) return 'dim';
    return 'default';
}
