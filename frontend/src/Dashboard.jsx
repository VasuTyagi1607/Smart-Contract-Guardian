import React, { useState, useEffect, useRef, useMemo, useCallback } from 'react';
import axios from 'axios';
import { useDropzone } from 'react-dropzone';
import { motion, AnimatePresence } from 'framer-motion';
import {
    Shield, ShieldCheck, Search, BrainCircuit, Swords, Code2, FileText,
    Download, RotateCcw, Play, Loader2, Check, Crosshair, Bug, Ban, Radar, Filter,
    ChevronDown, Zap, Flame,
} from 'lucide-react';
import { parseProgress } from './lib/parseProgress';
import { narrate } from './lib/narrate';
import SectionDiagram from './components/SectionDiagram';
import FindingsList from './components/FindingsList';
import LogicAudit from './components/LogicAudit';
import RedTeamTerminal from './components/RedTeamTerminal';
import DiffViewer from './components/DiffViewer';
import ExploitSimulation from './components/ExploitSimulation';
import Logo from './components/Logo';
import BackgroundFX from './components/BackgroundFX';

const API_BASE = 'http://localhost:8010';
const MAX_MULTI_FILES = 5;   // keep in sync with backend MAX_FILES

const AGENTS = [
    { key: 'detective', label: 'Detective', icon: Search },
    { key: 'verify', label: 'Verifier', icon: BrainCircuit },
    { key: 'logic', label: 'Logic', icon: BrainCircuit },
    { key: 'gatekeeper', label: 'Gatekeeper', icon: ShieldCheck },
    { key: 'redteam', label: 'Red Team', icon: Swords },
    { key: 'report', label: 'Report', icon: FileText },
];
const SECTIONS = [
    { key: 'findings', label: 'Static Findings', icon: Search, diagram: 'findings', cap: 'scanning source · flagging risks', desc: 'Slither statically analyses the contract and flags suspicious patterns across the whole codebase — the raw material every later stage works from.' },
    { key: 'verification', label: 'Verification', icon: Filter, diagram: 'verification', cap: 'raw flags → filtered', desc: 'The Verifier reviews every raw Slither flag with an LLM, removing duplicates and false positives and assigning a real severity — so only genuine issues move forward.' },
    { key: 'logic', label: 'Logic Audit', icon: BrainCircuit, diagram: 'logic', cap: 'four-lens reasoning', desc: 'A reasoning model examines the contract through four lenses — storage layout, state invariants, access control, and economic flows — to find design flaws scanners can’t see.' },
    { key: 'gatekeeper', label: 'Gatekeeper', icon: ShieldCheck, diagram: 'gatekeeper', cap: 'claim vs. source · verified or rejected', desc: 'Every AI finding is matched against the real source code. If the cited snippet isn’t actually there, the finding is rejected — this deterministic check keeps the report free of hallucinations.' },
    { key: 'redteam', label: 'Red Team', icon: Swords, diagram: 'redteam', cap: 'live foundry exploit · proven', desc: 'For every critical bug, Guardian writes a Foundry exploit and actually runs it against the real contract. A green result is mathematical proof the vulnerability is exploitable — not just a theory.' },
    { key: 'code', label: 'Fixed Code', icon: Code2, diagram: 'code', cap: 'reordered · checks-effects-interactions', desc: 'Guardian rewrites the contract to close every confirmed bug while preserving behaviour. Review it like a pull request — line-by-line (Unified) or side-by-side (Split).' },
];
const TONE = { ok: 'text-emerald-400', info: 'text-sky-400', crit: 'text-fuchsia-400', warn: 'text-amber-400', dim: 'text-gray-500' };
const NARR_ICON = { search: Search, brain: BrainCircuit, check: Check, x: Ban, shield: ShieldCheck, ban: Ban, swords: Swords, crosshair: Crosshair, loader: Loader2, boom: Crosshair, file: FileText, trophy: ShieldCheck, clock: Loader2, cpu: Radar };

export default function Dashboard() {
    const [status, setStatus] = useState('idle');       // idle | scanning | completed | error
    const [lines, setLines] = useState([]);
    const [elapsed, setElapsed] = useState(0);
    const [report, setReport] = useState(null);
    const [manuals, setManuals] = useState([]);
    const [fixedCode, setFixedCode] = useState('');
    const [originalCode, setOriginalCode] = useState('');
    const [contract, setContract] = useState('');
    const [activeSec, setActiveSec] = useState('overview');
    // Multi-file state — rendered on THIS same page, not a separate view.
    const [multiFiles, setMultiFiles] = useState(null);   // >1 .sol picked
    const [multiStatus, setMultiStatus] = useState('idle'); // idle|scanning|completed|error
    const [multiResult, setMultiResult] = useState(null);
    const [multiNote, setMultiNote] = useState(null);
    const [errorMsg, setErrorMsg] = useState(null);
    const multiPoll = useRef(null);

    // When the single-file pipeline fails, fetch the human reason to show it.
    useEffect(() => {
        if (status !== 'error') { setErrorMsg(null); return; }
        axios.get(`${API_BASE}/status`).then(({ data }) => setErrorMsg(data?.error || null)).catch(() => {});
    }, [status]);
    const lineIx = useRef(0);
    const fileRef = useRef(null);

    const prog = useMemo(() => parseProgress(lines, status), [lines, status]);
    const scanning = status === 'scanning' || status === 'starting';

    // poll the live feed + progressively load results while running
    useEffect(() => {
        if (status === 'idle' || status === 'error') return;
        let alive = true;
        const tick = async () => {
            let gotProgress = false;
            try {
                const { data } = await axios.get(`${API_BASE}/progress`, { params: { since: lineIx.current } });
                if (!alive) return;
                gotProgress = true;
                if (data.lines?.length) { lineIx.current += data.lines.length; setLines((p) => [...p, ...data.lines]); }
                setElapsed(data.elapsed || 0);
                if (data.status === 'completed' || data.status === 'error') setStatus(data.status);
            } catch { /* backend catching up */ }
            if (!gotProgress) {
                // fallback so the UI still finishes even if /progress is unavailable
                try { const s = (await axios.get(`${API_BASE}/status`)).data?.status; if (s === 'completed' || s === 'error') setStatus(s); } catch { /* */ }
            }
            try {
                const [r, m, f] = await Promise.all([
                    axios.get(`${API_BASE}/report`), axios.get(`${API_BASE}/manuals`), axios.get(`${API_BASE}/fixed-code`),
                ]);
                if (!alive) return;
                setReport(r.data); setManuals(m.data || []); setFixedCode(f.data?.code || '');
            } catch { /* results not ready */ }
        };
        const id = setInterval(tick, 900);
        tick();
        return () => { alive = false; clearInterval(id); };
    }, [status]);

    // scroll spy
    useEffect(() => {
        const obs = new IntersectionObserver(
            (es) => es.forEach((e) => { if (e.isIntersecting) setActiveSec(e.target.id); }),
            { rootMargin: '-16% 0px -72% 0px' });
        document.querySelectorAll('section[data-sec]').forEach((s) => obs.observe(s));
        return () => obs.disconnect();
    }, [status]);

    const startPick = () => fileRef.current?.click();
    // Shared entry for BOTH the file dialog and drag-and-drop.
    const handleFiles = (list) => {
        const picked = Array.from(list || []).filter((f) => f.name.endsWith('.sol'));
        if (!picked.length) return;
        // AUTO-DETECT: more than one .sol -> multi-file pipeline, on THIS page.
        if (picked.length > 1) {
            let files = picked, note = null;
            if (files.length > MAX_MULTI_FILES) {
                note = `You added ${files.length} files — only the first ${MAX_MULTI_FILES} are audited (cap).`;
                files = files.slice(0, MAX_MULTI_FILES);
            }
            startMultiAudit(files, note);
            return;
        }
        const file = picked[0];
        const rd = new FileReader(); rd.onload = (ev) => setOriginalCode(ev.target.result); rd.readAsText(file);
        setContract(file.name); setLines([]); lineIx.current = 0; setElapsed(0);
        setReport(null); setManuals([]); setFixedCode(''); setActiveSec('overview');
        setStatus('scanning');
        const fd = new FormData(); fd.append('file', file);
        axios.post(`${API_BASE}/upload`, fd).catch(() => setStatus('error'));
    };
    const startMultiAudit = (picked, note = null) => {
        setMultiFiles(picked); setMultiResult(null); setMultiStatus('scanning'); setMultiNote(note);
        setContract(`${picked.length} contracts`); setActiveSec('overview');
        window.scrollTo({ top: 0, behavior: 'smooth' });
        const fd = new FormData();
        picked.forEach((f) => { fd.append('files', f); fd.append('rel_paths', f.webkitRelativePath || f.name); });
        fd.append('mode', 'auto');
        axios.post(`${API_BASE}/audit-multi`, fd).catch(() => setMultiStatus('error'));
        clearInterval(multiPoll.current);
        multiPoll.current = setInterval(async () => {
            try {
                const { data } = await axios.get(`${API_BASE}/multi-result`);
                if (data.status === 'completed') { clearInterval(multiPoll.current); setMultiResult(data.result); setMultiStatus('completed'); }
                else if (data.status === 'error') { clearInterval(multiPoll.current); setMultiStatus('error'); }
            } catch (_) { /* keep polling */ }
        }, 1500);
    };
    const onFile = (e) => { handleFiles(e.target.files); e.target.value = ''; };
    const onDropFiles = useCallback((accepted) => handleFiles(accepted), []);
    const { getRootProps: getDropProps, getInputProps: getDropInput, isDragActive } = useDropzone({
        onDrop: onDropFiles, accept: { 'text/plain': ['.sol'] }, multiple: true, noClick: true, noKeyboard: true,
    });
    const reset = () => {
        setStatus('idle'); setLines([]); lineIx.current = 0; setElapsed(0);
        setReport(null); setManuals([]); setFixedCode(''); setContract(''); setActiveSec('overview');
        setMultiFiles(null); setMultiResult(null); setMultiStatus('idle'); clearInterval(multiPoll.current);
        window.scrollTo({ top: 0, behavior: 'smooth' });
    };

    // stage done helpers
    const done = (k) => prog.stages.find((s) => s.key === k)?.status === 'done';
    const finished = status === 'completed';
    const staticFindings = (report?.code_vulnerabilities || []).filter((i) => i && i.is_vulnerability !== false);
    const logicFindings = report?.logic_vulnerabilities || [];
    const confirmed = manuals.filter((m) => /STATUS:CONFIRMED/.test(m.content || '')).length;
    const rawFlags = prog.stats.issues;
    const rejected = prog.stats.rejected;
    const dismissed = Math.max(0, rawFlags - staticFindings.length - rejected); // verifier false positives
    const ready = {
        findings: done('gatekeeper') || finished,
        verification: done('gatekeeper') || finished,
        logic: done('logic') || finished,
        gatekeeper: done('gatekeeper') || finished,
        redteam: done('redteam') || finished || manuals.length > 0,
        code: finished,
    };
    const navCount = { findings: staticFindings.length || '', verification: dismissed || '', logic: logicFindings.length || '', gatekeeper: rejected || '', redteam: confirmed || '' };

    // ---- multi-file aggregates (same sections, grouped by file) ----
    const isMulti = !!multiFiles;
    const mDone = multiStatus === 'completed';
    const mEntries = multiResult ? Object.values(multiResult.files).sort((a, b) => (b.risk - a.risk) || (b.slither.length - a.slither.length)) : [];
    const mAgg = {
        findings: mEntries.reduce((n, e) => n + (e.verified?.length || 0), 0),
        verification: mEntries.reduce((n, e) => n + (e.stats?.dismissed || 0), 0),
        logic: mEntries.reduce((n, e) => n + (e.logic?.length || 0), 0),
        gatekeeper: mEntries.reduce((n, e) => n + (e.stats?.dismissed || 0), 0),
        redteam: multiResult?.exploits_confirmed || 0,
    };
    const uReady = isMulti
        ? { findings: mDone, verification: mDone, logic: mDone, gatekeeper: mDone, redteam: mDone, code: mDone }
        : ready;
    const uCount = isMulti
        ? { findings: mAgg.findings || '', verification: mAgg.verification || '', logic: mAgg.logic || '', gatekeeper: mAgg.gatekeeper || '', redteam: mAgg.redteam || '' }
        : navCount;

    return (
        <div {...getDropProps()} className="relative min-h-screen bg-background text-text font-sans">
            <div className="app-ambient" />
            <BackgroundFX />
            <input ref={fileRef} type="file" accept=".sol" multiple className="hidden" onChange={onFile} />
            <input {...getDropInput()} />

            {/* Drag-anywhere overlay — drop 1 file (single audit) or many / a folder (multi) */}
            {isDragActive && (
                <div className="fixed inset-0 z-50 grid place-items-center bg-background/80 backdrop-blur-sm pointer-events-none">
                    <div className="border-2 border-dashed border-primary rounded-2xl px-12 py-10 text-center">
                        <div className="text-primary text-lg font-bold">Drop to analyse</div>
                        <div className="text-muted text-sm mt-1">1 file → full audit · many / a folder → multi-file</div>
                    </div>
                </div>
            )}

            {/* Top bar */}
            <div className="relative z-20 sticky top-0 flex items-center gap-3 px-4 md:px-11 py-3 bg-background/85 backdrop-blur border-b border-border">
                <Logo size={92} />
                <div>
                    <div className="text-2xl font-bold text-white tracking-tight">Smart Contract Guardian</div>
                    <div className="font-mono text-[13px] text-muted">{contract || 'no contract loaded'}</div>
                </div>
                <div className="ml-auto flex items-center gap-5">
                    {!multiFiles && [['findings', staticFindings.length, 'text-sky-400'], ['logic', logicFindings.length, 'text-violet-400'], ['exploits', confirmed, 'text-emerald-400']].map(([l, v, c]) => (
                        <div key={l} className="text-right hidden sm:block"><div className={`text-base font-bold tabular-nums ${c}`}>{v}</div><div className="font-mono text-[8.5px] uppercase tracking-wider text-muted">{l}</div></div>
                    ))}
                    {multiFiles && multiResult && (
                        <div className="text-right hidden sm:block"><div className="text-base font-bold tabular-nums text-emerald-400">{multiResult.files_deep}</div><div className="font-mono text-[8.5px] uppercase tracking-wider text-muted">deep</div></div>
                    )}
                    {(finished || multiFiles) && <button onClick={reset} className="flex items-center gap-1.5 border border-border hover:border-muted text-muted hover:text-text rounded-lg px-3 py-2 text-[13px] font-semibold transition-colors"><RotateCcw size={14} /> Reset</button>}
                    {finished && !multiFiles && <button onClick={() => window.open(`${API_BASE}/download-pdf`, '_blank')} className="flex items-center gap-1.5 bg-secondary text-[#021018] rounded-lg px-3.5 py-2 text-[13px] font-semibold"><Download size={14} /> Download PDF</button>}
                </div>
            </div>

            {/* Section nav — same sections for single AND multi */}
            <div className="relative z-10 sticky top-[57px] bg-background/90 backdrop-blur border-b border-border">
                <div className="max-w-[1160px] mx-auto flex gap-0.5 px-4 md:px-11 overflow-x-auto custom-scrollbar">
                    <NavLink id="overview" label="Overview" icon={Radar} active={activeSec} />
                    {SECTIONS.map((s) => (
                        <NavLink key={s.key} id={s.key} label={s.label} icon={s.icon} active={activeSec} count={uCount[s.key]} locked={!uReady[s.key]} />
                    ))}
                </div>
            </div>

            <div className="relative z-[1] max-w-[1160px] mx-auto px-4 md:px-11 pb-28 pt-10 flex flex-col gap-14">
                {/* OVERVIEW */}
                <section id="overview" data-sec className="scroll-mt-32">
                    <SecHead icon={Radar} tone="text-secondary" title="Overview" />
                    {isMulti ? (
                        <MultiOverview status={multiStatus} result={multiResult} count={multiFiles.length} note={multiNote} />
                    ) : (
                        <>
                            <p className="text-[15px] text-gray-400 leading-relaxed max-w-[70ch] mb-5">
                                Six specialised agents inspect the contract in sequence — static analysis, verification, deep logic reasoning, a deterministic gatekeeper, live exploitation, and reporting. The report fills in below as each stage completes.
                            </p>
                            <Overview {...{ prog, status, scanning, finished, contract, elapsed, startPick, errorMsg }} />
                            <MissionLog lines={lines} />
                        </>
                    )}
                </section>

                {/* content sections — single contract, or every file grouped under each section */}
                {SECTIONS.map((s) => (
                    <section key={s.key} id={s.key} data-sec className="scroll-mt-32">
                        <SecHead icon={s.icon} tone={s.key === 'logic' ? 'text-violet-400' : s.key === 'redteam' ? 'text-rose-400' : s.key === 'code' ? 'text-emerald-400' : 'text-secondary'} title={s.label} />
                        <p className="text-[15px] text-gray-400 leading-relaxed max-w-[70ch] mb-[18px]">{s.desc}</p>
                        <SectionDiagram kind={s.diagram} cap={s.cap} />
                        {!uReady[s.key]
                            ? <Pending active={isMulti ? multiStatus === 'scanning' : scanning} label={PENDING[s.key]} />
                            : isMulti
                                ? <div className="flex flex-col gap-4">
                                    {mEntries.map((e) => <FileGroup key={e.file} e={e} sectionKey={s.key} />)}
                                </div>
                                : <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }}>
                                    {s.key === 'findings' && <FindingsList issues={report?.code_vulnerabilities} />}
                                    {s.key === 'verification' && <VerificationPanel raw={rawFlags} dismissed={dismissed} kept={staticFindings.length + logicFindings.length} />}
                                    {s.key === 'logic' && (logicFindings.length ? <LogicAudit issues={logicFindings} /> : <Empty label="No logic-level bugs surfaced." />)}
                                    {s.key === 'gatekeeper' && <GatekeeperPanel rejected={prog.rejectedList} confirmedCount={staticFindings.length + logicFindings.length} />}
                                    {s.key === 'redteam' && <RedTeamTerminal manuals={manuals} />}
                                    {s.key === 'code' && <DiffViewer originalCode={originalCode} fixedCode={fixedCode} fileName={contract} />}
                                </motion.div>}
                    </section>
                ))}
            </div>
        </div>
    );
}

// ---- Multi-file overview helpers (ring, flow strip, stat tiles) ----
function MultiRing({ scanning, done, big }) {
    const sz = big ? 108 : 84, R = big ? 44 : 34, cxy = sz / 2, C = 2 * Math.PI * R;
    const pct = done ? 100 : scanning ? 72 : 0;
    return (
        <div className="relative shrink-0" style={{ width: sz, height: sz }}>
            <svg viewBox={`0 0 ${sz} ${sz}`} className={`w-full h-full -rotate-90 ${scanning ? 'gx-spin-slow' : ''}`}>
                <circle cx={cxy} cy={cxy} r={R} fill="none" stroke="#1a2636" strokeWidth="5" />
                <circle cx={cxy} cy={cxy} r={R} fill="none" stroke={done ? '#34d399' : 'url(#mgg)'} strokeWidth="5" strokeLinecap="round"
                    strokeDasharray={C} strokeDashoffset={C - (C * pct) / 100} style={{ transition: 'stroke-dashoffset .6s ease' }} />
                <defs><linearGradient id="mgg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#38bdf8" /><stop offset="1" stopColor="#818cf8" /></linearGradient></defs>
            </svg>
            <div className="absolute inset-0 grid place-items-center text-secondary">
                {done ? <ShieldCheck size={big ? 34 : 26} className="text-primary" /> : <Loader2 size={big ? 30 : 24} className="animate-spin" />}
            </div>
        </div>
    );
}

const STEPS = [
    { icon: Search, label: 'Detect', tone: 'text-sky-400' },
    { icon: Filter, label: 'Triage', tone: 'text-amber-400' },
    { icon: ShieldCheck, label: 'Verify', tone: 'text-sky-400' },
    { icon: BrainCircuit, label: 'Logic', tone: 'text-violet-400' },
    { icon: Swords, label: 'Forge', tone: 'text-rose-400' },
];
function FlowStrip({ scanning }) {
    return (
        <div className="flex items-center gap-1.5 flex-wrap">
            {STEPS.map((s, i) => (
                <React.Fragment key={s.label}>
                    <div className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-border bg-surface text-xs ${s.tone}`}>
                        <s.icon size={13} />{s.label}
                        {scanning && <motion.span className="w-1 h-1 rounded-full bg-current" animate={{ opacity: [0.2, 1, 0.2] }} transition={{ duration: 1.2, repeat: Infinity, delay: i * 0.15 }} />}
                    </div>
                    {i < STEPS.length - 1 && <span className="text-muted/40">›</span>}
                </React.Fragment>
            ))}
        </div>
    );
}

function StatTile({ value, label, tone }) {
    return (
        <div className="flex-1 min-w-[120px] rounded-xl border border-border bg-surface px-4 py-3">
            <div className={`text-2xl font-bold tabular-nums ${tone}`}>{value}</div>
            <div className="font-mono text-[9px] uppercase tracking-wider text-muted mt-0.5">{label}</div>
        </div>
    );
}

// A file's slice of ONE section. Raw Slither findings are mapped into the shape
// FindingsList expects so detection-only files still render in the Findings section.
function asFindings(e) {
    if (e.verified && e.verified.length) return e.verified;
    return (e.slither || []).map((f) => ({
        original_check: f.check, true_impact: f.impact, line_number: f.line ?? f.slither_line,
        explanation: f.description, is_vulnerability: true,
    }));
}

function FileGroup({ e, sectionKey }) {
    const deep = e.depth === 'deep';
    const count = sectionKey === 'findings' ? asFindings(e).length
        : sectionKey === 'logic' ? (e.logic?.length || 0)
            : sectionKey === 'redteam' ? (e.manuals?.length || 0)
                : sectionKey === 'code' ? (e.fixedCode ? 1 : 0)
                    : (e.stats?.dismissed || 0);
    return (
        <motion.div layout initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }}
            className="rounded-xl border border-border bg-surface/40 overflow-hidden">
            <div className="flex items-center gap-2 px-4 py-2.5 border-b border-border bg-white/[0.02]">
                <Code2 size={14} className="text-primary shrink-0" />
                <span className="font-mono text-sm text-white truncate">{e.file}</span>
                {!deep && <span className="text-[10px] text-amber-400/90" title={e.reason || ''}>detection-only{e.reason ? ` · ${e.reason}` : ''}</span>}
                <span className="ml-auto text-xs text-muted">{count || '—'}</span>
            </div>
            <div className="p-4">
                {sectionKey === 'findings' && <FindingsList issues={asFindings(e)} />}
                {sectionKey === 'verification' && <VerificationPanel raw={e.stats?.raw ?? e.slither?.length ?? 0} dismissed={e.stats?.dismissed ?? 0} kept={e.stats?.kept ?? 0} />}
                {sectionKey === 'logic' && (e.logic?.length ? <LogicAudit issues={e.logic} /> : <Empty label="No logic-level bugs surfaced." />)}
                {sectionKey === 'gatekeeper' && <GatekeeperPanel rejected={[]} confirmedCount={e.stats?.kept ?? 0} />}
                {sectionKey === 'redteam' && (e.manuals?.length ? <RedTeamTerminal manuals={e.manuals} /> : <Empty label={deep ? 'No High/Critical bug to weaponise.' : 'Deep stages skipped — no exploit run.'} />)}
                {sectionKey === 'code' && (e.fixedCode ? <DiffViewer originalCode={e.original} fixedCode={e.fixedCode} fileName={e.file} /> : <Empty label="No fix generated (no confirmed bug, or budget)." />)}
            </div>
        </motion.div>
    );
}

function MultiOverview({ status, result, count, note }) {
    const scanning = status === 'scanning';
    const done = status === 'completed';
    const err = status === 'error';
    const entries = result ? Object.values(result.files) : [];
    const totalFindings = entries.reduce((n, e) => n + (e.slither?.length || 0), 0);
    const sev = { High: 0, Medium: 0, Low: 0, Informational: 0 };
    entries.forEach((e) => (e.slither || []).forEach((f) => { const k = f.impact === 'Critical' ? 'High' : f.impact; if (sev[k] != null) sev[k]++; }));
    const sevTotal = Object.values(sev).reduce((a, b) => a + b, 0) || 1;
    const bars = [['High', sev.High, '#fb7185'], ['Medium', sev.Medium, '#fbbf24'], ['Low', sev.Low, '#38bdf8'], ['Informational', sev.Informational, '#6b7f98']];
    return (
        <>
            <p className="text-[15px] text-gray-400 leading-relaxed max-w-[72ch] mb-5">
                Every contract gets the identical pipeline — static analysis, verification, deep logic,
                a gatekeeper, live Foundry exploits, and a fix. Each section below lists the findings for
                <span className="text-text"> all {count} files</span>, grouped by file.
            </p>
            {note && <div className="mb-4 text-xs text-amber-400 bg-amber-500/10 border border-amber-500/25 rounded-lg px-3 py-2">{note}</div>}
            <div className="rounded-2xl border border-border bg-surface p-6">
                <div className="flex items-center gap-6 flex-wrap">
                    <MultiRing scanning={scanning} done={done} big />
                    <div className="flex-1 min-w-[240px]">
                        <motion.h3 key={status} initial={{ opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }} className="text-[22px] font-bold tracking-tight text-white">
                            {err ? 'Audit failed' : scanning ? `Analysing ${count} contracts…` : done ? 'Analysis complete' : 'Preparing…'}
                        </motion.h3>
                        {done && result && (
                            <div className="flex flex-wrap items-center gap-3 mt-2 text-sm">
                                <span className="px-3 py-1 rounded-full bg-primary/10 text-primary border border-primary/30">
                                    {result.mode === 'project' ? '🔗 linked project — imports resolved' : '📄 independent files'}
                                </span>
                                {result.llm_available === false && <span className="text-amber-400 text-xs">LLM skipped — {result.llm_reason || 'budget'} (detection-only)</span>}
                            </div>
                        )}
                        {scanning && <p className="text-sm text-muted mt-2">Same six-agent pipeline, run on every file. This can take a little while.</p>}
                        {err && <p className="text-sm text-rose-400 mt-2">Something went wrong. Check the server, then Reset and retry.</p>}
                        <div className="mt-4"><FlowStrip scanning={scanning} /></div>
                    </div>
                </div>
                {done && result && (
                    <>
                        <div className="flex gap-3 flex-wrap mt-6">
                            <StatTile value={result.file_count} label="contracts" tone="text-white" />
                            <StatTile value={totalFindings} label="findings" tone="text-sky-400" />
                            <StatTile value={result.files_deep} label="deep-audited" tone="text-emerald-400" />
                            <StatTile value={result.exploits_confirmed ?? 0} label="exploits proven" tone="text-rose-400" />
                        </div>
                        {sevTotal > 1 && (
                            <div className="mt-5">
                                <div className="h-2.5 rounded-full overflow-hidden flex bg-white/5">
                                    {bars.map(([k, v, c]) => v > 0 && <div key={k} style={{ width: `${(v / sevTotal) * 100}%`, background: c }} title={`${k}: ${v}`} />)}
                                </div>
                                <div className="flex gap-4 mt-2 flex-wrap">
                                    {bars.map(([k, v, c]) => <span key={k} className="flex items-center gap-1.5 text-xs text-muted"><span className="w-2 h-2 rounded-full" style={{ background: c }} />{k} {v}</span>)}
                                </div>
                            </div>
                        )}
                    </>
                )}
            </div>
        </>
    );
}

const PENDING = {
    findings: 'Runs after you start — verified findings appear here.',
    verification: 'The Verifier filters the raw Slither flags once the scan completes.',
    logic: 'Deep logic reasoning runs alongside the static pass.',
    gatekeeper: 'Validation runs after the static and logic passes.',
    redteam: 'Exploits are generated and executed on confirmed criticals.',
    code: 'The hardened contract and diff appear once fixes are generated.',
};

function SecHead({ icon: Icon, tone, title }) {
    return (
        <div className="flex items-center gap-3 mb-2">
            <div className={`w-[38px] h-[38px] rounded-xl grid place-items-center bg-white/[0.04] ${tone}`}><Icon size={18} /></div>
            <h2 className="text-[23px] font-bold tracking-tight">{title}</h2>
        </div>
    );
}

function NavLink({ id, label, icon: Icon, active, count, locked }) {
    const on = active === id;
    return (
        <a href={`#${id}`} className={`flex items-center gap-2 px-4 py-[15px] text-[14.5px] font-semibold whitespace-nowrap border-b-2 transition-colors
            ${on ? 'text-white border-secondary' : 'text-muted border-transparent hover:text-text'} ${locked ? 'opacity-40 pointer-events-none' : ''}`}>
            <Icon size={16} className={on ? 'text-secondary' : ''} /> {label}
            {count !== undefined && count !== '' && <span className={`font-mono text-[10.5px] px-1.5 rounded-full ${on ? 'bg-secondary/20 text-secondary' : 'bg-white/5 text-muted'}`}>{count}</span>}
        </a>
    );
}

function Overview({ prog, status, scanning, finished, contract, elapsed, startPick, errorMsg }) {
    const { pct, stages, stats, currentVector } = prog;
    const active = stages.find((s) => s.status === 'active');
    const R = 52, C = 2 * Math.PI * R;
    const headline = status === 'error' ? 'Pipeline hit a snag' : finished ? 'Audit complete' : currentVector ? `Weaponizing ${currentVector}` : active ? `${active.label} at work` : status === 'idle' ? 'Ready to audit' : 'Starting…';
    const desc = status === 'idle'
        ? 'Load a Solidity contract and press Start — the full six-agent pipeline runs and the report fills in below.'
        : finished ? 'Exploits proven against the live contract, findings verified by the gatekeeper, a hardened contract and PDF ready.'
            : active ? active.sub : 'Spinning up the agents…';

    return (
        <div className="flex flex-wrap items-center gap-8 bg-gradient-to-br from-surface to-background border border-border rounded-2xl p-7">
            <div className={`relative w-[200px] h-[200px] shrink-0 gx-ring ${status === 'idle' ? 'dull' : ''}`}>
                <svg className="absolute inset-0" width="200" height="200" viewBox="0 0 120 120">
                    <circle cx="60" cy="60" r={R} fill="none" stroke="#1a2636" strokeWidth="5" />
                    <circle id="arc" cx="60" cy="60" r={R} fill="none" stroke={status === 'error' ? '#fb7185' : finished ? '#34d399' : 'url(#gg)'} strokeWidth="5" strokeLinecap="round"
                        strokeDasharray={C} strokeDashoffset={C - (C * pct) / 100} transform="rotate(-90 60 60)" style={{ transition: 'stroke-dashoffset .6s cubic-bezier(.3,.8,.3,1)' }} />
                    <defs><linearGradient id="gg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#38bdf8" /><stop offset="1" stopColor="#818cf8" /></linearGradient></defs>
                </svg>
                {scanning && <div className="gx-sweep" />}
                <div className="absolute inset-0 flex flex-col items-center justify-center gap-2">
                    {status === 'idle'
                        ? <button onClick={startPick} className="flex items-center gap-2 bg-secondary text-[#021018] rounded-xl px-5 py-3 text-[15px] font-bold shadow-[0_8px_24px_-8px_rgba(56,189,248,.6)] hover:-translate-y-px transition-transform"><Play size={16} fill="currentColor" /> Start Analysis</button>
                        : <div className="grid place-items-center text-secondary">{finished ? <ShieldCheck size={32} className="text-primary" /> : <Loader2 size={30} className="animate-spin" />}</div>}
                    <div className="text-center">
                        <div className="text-[26px] font-bold text-white leading-none tabular-nums">{pct}%</div>
                        <div className="font-mono text-[8.5px] uppercase tracking-[0.2em] text-muted mt-1">{status === 'idle' ? 'ready' : finished ? 'complete' : active ? active.label : 'analysing'}</div>
                    </div>
                </div>
            </div>
            <div className="flex-1 min-w-[260px]">
                <div className="font-mono text-[10px] uppercase tracking-widest text-muted mb-1.5 flex items-center gap-2">
                    <span className={`w-2 h-2 rounded-full ${scanning ? 'bg-alert animate-pulse' : 'bg-muted'}`} />{status === 'idle' ? 'idle' : finished ? 'done' : 'live'} · {elapsed}s
                </div>
                <motion.h3 key={headline} initial={{ opacity: 0, y: 5 }} animate={{ opacity: 1, y: 0 }} className="text-[22px] font-bold tracking-tight">{headline}</motion.h3>
                <motion.p key={desc} initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="text-sm text-gray-400 leading-relaxed mt-2 min-h-[3em] max-w-[60ch]">{desc}</motion.p>
                {status === 'error' && errorMsg && (
                    <div className="mt-2 flex items-start gap-2 text-[13px] text-rose-300 bg-rose-500/10 border border-rose-500/30 rounded-lg px-3 py-2.5 max-w-[60ch]">
                        <Ban size={15} className="text-rose-400 mt-0.5 shrink-0" />
                        <span>{errorMsg}</span>
                    </div>
                )}
                {status === 'idle' && (
                    <div className="text-xs text-muted mt-1 max-w-[60ch]">
                        <span className="text-text">1 contract</span> → full audit ·
                        <span className="text-text"> several files or a folder</span> → multi-file scan.
                        <br />Click <span className="text-secondary">Start</span> (Cmd/Ctrl-click to pick many) — or just <span className="text-secondary">drag them onto the page</span>.
                    </div>
                )}
                <div className="flex flex-wrap gap-2 mt-4">
                    {AGENTS.map((a) => {
                        const st = stages.find((s) => s.key === a.key)?.status;
                        return (
                            <div key={a.key} className={`flex items-center gap-2 px-[11px] py-2 rounded-[10px] border text-xs font-semibold transition-colors
                                ${st === 'active' ? 'border-secondary/50 bg-secondary/[0.08] text-white' : st === 'done' ? 'border-primary/35 bg-primary/[0.06] text-text' : 'border-border bg-surface text-muted'}`}>
                                {st === 'done' ? <Check size={15} className="text-primary" /> : st === 'active' ? <Loader2 size={15} className="animate-spin text-secondary" /> : <a.icon size={15} />}
                                {a.label}
                            </div>
                        );
                    })}
                </div>
            </div>
        </div>
    );
}

function MissionLog({ lines }) {
    const ref = useRef(null);
    const events = narrate(lines);
    useEffect(() => { if (ref.current) ref.current.scrollTop = ref.current.scrollHeight; }, [lines]);
    return (
        <div className="mt-5 border border-border rounded-2xl bg-[#060a11] overflow-hidden">
            <div className="flex items-center gap-2 px-4 py-2.5 border-b border-border bg-surface/40 font-mono text-[11px] text-muted">
                <FileText size={13} className="text-secondary" /> live mission log
                <span className="ml-auto flex items-center gap-1.5"><span className="w-1.5 h-1.5 rounded-full bg-alert animate-pulse" /> streaming</span>
            </div>
            <div ref={ref} className="h-[160px] overflow-y-auto custom-scrollbar p-3.5">
                {events.length === 0 && <div className="text-muted text-sm animate-pulse flex items-center gap-2"><Radar size={15} className="animate-spin" /> Waiting to start…</div>}
                <AnimatePresence initial={false}>
                    {events.map((e) => {
                        const Icon = NARR_ICON[e.icon] || Search;
                        return (
                            <motion.div key={e.id} layout initial={{ opacity: 0, x: -10 }} animate={{ opacity: 1, x: 0 }} className={`flex items-start gap-2.5 px-2 py-1.5 rounded-lg ${e.big ? 'bg-emerald-500/10 border border-emerald-500/20' : ''}`}>
                                <span className={`mt-0.5 ${TONE[e.tone] || 'text-gray-300'}`}><Icon size={e.big ? 16 : 14} className={e.icon === 'loader' ? 'animate-spin' : ''} /></span>
                                <span className={`flex-1 ${e.big ? 'text-[13px] font-bold text-white' : 'text-[12.5px] text-gray-200'}`}>{e.title}</span>
                                <span className="font-mono text-[9.5px] text-gray-600 mt-1">{e.t}s</span>
                            </motion.div>
                        );
                    })}
                </AnimatePresence>
            </div>
        </div>
    );
}

function VerificationPanel({ raw, dismissed, kept }) {
    const Stat = ({ v, label, tone }) => (
        <div className="flex-1 min-w-[120px] bg-surface border border-border rounded-xl px-4 py-3 text-center">
            <div className={`text-2xl font-bold tabular-nums ${tone}`}>{v}</div>
            <div className="font-mono text-[9.5px] uppercase tracking-wider text-muted mt-1">{label}</div>
        </div>
    );
    return (
        <div>
            <div className="flex flex-wrap gap-3 mb-3">
                <Stat v={raw || '—'} label="raw flags" tone="text-sky-400" />
                <Stat v={dismissed} label="false positives dismissed" tone="text-amber-400" />
                <Stat v={kept} label="passed to validation" tone="text-emerald-400" />
            </div>
            <div className="flex items-center gap-2.5 text-[13.5px] text-gray-300 border border-border rounded-xl px-4 py-3 bg-surface">
                <Filter size={15} className="text-secondary shrink-0" />
                The Verifier reviewed <b className="text-white mx-1">{raw || 'the'}</b> raw Slither flags and dismissed <b className="text-white mx-1">{dismissed}</b> as duplicates or false positives — keeping only genuine issues for the Gatekeeper to validate.
            </div>
        </div>
    );
}

function GatekeeperPanel({ rejected = [], confirmedCount }) {
    return (
        <div>
            <div className="flex flex-col gap-2.5 mb-3">
                <div className="flex items-center gap-2.5 text-[13.5px] text-gray-300 border border-border rounded-xl px-4 py-3 bg-surface">
                    <Check size={15} className="text-primary shrink-0" strokeWidth={2.5} /><b className="text-white">{confirmedCount} findings confirmed</b> — citation located in the source
                </div>
                <div className="flex items-center gap-2.5 text-[13.5px] text-gray-300 border border-border rounded-xl px-4 py-3 bg-surface">
                    <Ban size={15} className="text-rose-400 shrink-0" /><b className="text-white">{rejected.length} rejected as hallucinations</b> — cited code not present
                </div>
            </div>
            <div className="flex flex-wrap gap-2">
                {rejected.map((r, i) => <span key={i} className="font-mono text-[11px] text-rose-200 bg-rose-500/10 border border-rose-500/25 rounded-lg px-2.5 py-1 line-through decoration-rose-500/50">{r}</span>)}
            </div>
        </div>
    );
}

function Pending({ active, label }) {
    return (
        <div className="flex items-center gap-3 border border-dashed border-border rounded-2xl px-5 py-5 text-muted text-[13.5px] bg-surface/60">
            {active ? <Loader2 size={16} className="animate-spin text-secondary" /> : <span className="w-4 h-4 rounded-full border-2 border-border" />}
            {label}
        </div>
    );
}
function Empty({ label }) {
    return <div className="p-10 text-center text-muted border border-dashed border-border rounded-2xl">{label}</div>;
}
