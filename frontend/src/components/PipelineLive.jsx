import React, { useEffect, useRef, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
    Search, BrainCircuit, ShieldAlert, Lock, Swords, FileText, Cpu,
    Check, Loader2, Ban, Crosshair, Wrench, Flame, Trophy, Clock, X,
    Bug, ShieldCheck, Radar, ScrollText,
} from 'lucide-react';
import { narrate } from '../lib/narrate';

const STAGE_ICONS = { detective: Search, verify: BrainCircuit, logic: ShieldAlert, gatekeeper: Lock, redteam: Swords, report: FileText };
const STAGE_ROLE = {
    detective: 'Static analysis', verify: 'False-positive filter', logic: 'Deep reasoning',
    gatekeeper: 'Anti-hallucination', redteam: 'Live exploitation', report: 'Fix & document',
};
const STAGE_DESC = {
    detective: 'Running Slither static analysis — scanning the bytecode for known vulnerability patterns across the whole contract.',
    verify: 'Cross-examining each flagged issue against the source to strip out false positives and duplicate noise.',
    logic: 'Reasoning through four lenses — storage layout, state invariants, access control and economic flows — to catch bugs scanners miss.',
    gatekeeper: 'Matching every AI claim to the real code. If the cited snippet is not there, the finding is rejected — zero hallucinations.',
    redteam: 'Writing live Foundry exploits and running them against the real contract to prove each vulnerability end-to-end.',
    report: 'Generating the hardened contract, a stakeholder PDF, and per-exploit red-team playbooks.',
};
const STAGE_LABEL = { detective: 'scanning', verify: 'verifying', logic: 'reasoning', gatekeeper: 'validating', redteam: 'exploiting', report: 'reporting' };
const NARR_ICONS = {
    cpu: Cpu, search: Search, brain: BrainCircuit, check: Check, x: X, shield: ShieldCheck,
    ban: Ban, wrench: Wrench, swords: Swords, crosshair: Crosshair, loader: Loader2,
    boom: Flame, file: FileText, trophy: Trophy, clock: Clock,
};
const TONE = {
    ok: 'text-emerald-400', info: 'text-sky-400', crit: 'text-fuchsia-400',
    warn: 'text-amber-400', dim: 'text-gray-500',
};

/* ---------- scanner ring ---------- */
function ScannerRing({ pct, activeIcon: Icon, finished, errored, label }) {
    const R = 52, C = 2 * Math.PI * R;
    return (
        <div className="relative w-44 h-44 shrink-0">
            <svg className="w-44 h-44 -rotate-90" viewBox="0 0 120 120">
                <circle cx="60" cy="60" r={R} fill="none" stroke="#1a2636" strokeWidth="6" />
                <motion.circle cx="60" cy="60" r={R} fill="none"
                    stroke={errored ? '#fb7185' : finished ? '#34d399' : 'url(#g)'} strokeWidth="6" strokeLinecap="round"
                    strokeDasharray={C} animate={{ strokeDashoffset: C - (C * pct) / 100 }}
                    transition={{ ease: 'easeOut', duration: 0.6 }}
                    style={{ filter: 'drop-shadow(0 0 6px rgba(56,189,248,.4))' }} />
                <defs>
                    <linearGradient id="g" x1="0" y1="0" x2="1" y2="1">
                        <stop offset="0%" stopColor="#38bdf8" /><stop offset="100%" stopColor="#818cf8" />
                    </linearGradient>
                </defs>
            </svg>
            {!finished && !errored && (
                <motion.div className="absolute inset-2 rounded-full border border-secondary/20"
                    animate={{ rotate: 360 }} transition={{ duration: 3, repeat: Infinity, ease: 'linear' }}>
                    <div className="absolute -top-0.5 left-1/2 -ml-0.5 w-1 h-1 rounded-full bg-secondary shadow-[0_0_8px_#38bdf8]" />
                </motion.div>
            )}
            <div className="absolute inset-0 grid place-items-center text-center">
                <div>
                    <div className="grid place-items-center text-white">
                        {finished ? <ShieldCheck size={34} className="text-primary" />
                            : errored ? <X size={34} className="text-alert" />
                                : Icon ? <Icon size={30} className="text-secondary" /> : <Radar size={30} className="text-secondary" />}
                    </div>
                    <div className="text-3xl font-bold text-white leading-none mt-1.5 tabular-nums tracking-tight">{pct}%</div>
                    <div className="text-[9px] font-mono uppercase tracking-[0.2em] text-muted mt-1">{finished ? 'complete' : errored ? 'failed' : (label || 'analysing')}</div>
                </div>
            </div>
        </div>
    );
}

/* ---------- agent chip ---------- */
function AgentChip({ stage, i }) {
    const Icon = STAGE_ICONS[stage.key];
    const active = stage.status === 'active', done = stage.status === 'done', error = stage.status === 'error';
    return (
        <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: i * 0.05 }}
            className={`relative rounded-xl border p-3 overflow-hidden ${active ? 'border-secondary/50 bg-secondary/[0.07]' : done ? 'border-primary/30 bg-primary/[0.05]' : error ? 'border-alert/40 bg-alert/5' : 'border-border bg-surface'}`}>
            {active && <motion.div className="absolute inset-0 bg-gradient-to-r from-transparent via-secondary/10 to-transparent"
                animate={{ x: ['-100%', '100%'] }} transition={{ duration: 1.6, repeat: Infinity, ease: 'linear' }} />}
            <div className="relative flex items-center gap-2.5">
                <div className={`w-8 h-8 rounded-lg grid place-items-center shrink-0 ${done ? 'bg-primary text-white' : active ? 'text-secondary' : error ? 'text-alert' : 'text-muted'}`}>
                    {done ? <Check size={16} strokeWidth={3} /> : active ? <Loader2 size={16} className="animate-spin" /> : <Icon size={16} />}
                </div>
                <div className="min-w-0">
                    <div className={`text-xs font-bold truncate ${active || done ? 'text-text' : 'text-muted'}`}>{stage.label}</div>
                    <div className="text-[10px] text-muted truncate">{active ? stage.sub : STAGE_ROLE[stage.key]}</div>
                </div>
            </div>
        </motion.div>
    );
}

/* ---------- stat ---------- */
function Stat({ icon: Icon, label, value, tone }) {
    return (
        <div className="bg-surface border border-border rounded-xl px-4 py-3 flex items-center gap-3">
            <div className={`p-2 rounded-lg ${tone}`}><Icon size={18} /></div>
            <div>
                <AnimatePresence mode="popLayout">
                    <motion.div key={value} initial={{ y: -8, opacity: 0 }} animate={{ y: 0, opacity: 1 }} exit={{ y: 8, opacity: 0 }}
                        className="text-xl font-bold text-white leading-none">{value}</motion.div>
                </AnimatePresence>
                <div className="text-[10px] uppercase tracking-wider text-muted mt-1">{label}</div>
            </div>
        </div>
    );
}

/* ---------- main ---------- */
export default function PipelineLive({ progress, lines, elapsed, contract }) {
    const feedRef = useRef(null);
    const events = narrate(lines);

    useEffect(() => {
        if (feedRef.current) feedRef.current.scrollTop = feedRef.current.scrollHeight;
    }, [lines]);

    const { stages, pct, stats, currentVector, finished, errored } = progress;
    const activeStage = stages.find((s) => s.status === 'active');
    const ActiveIcon = activeStage ? STAGE_ICONS[activeStage.key] : null;
    const headline = errored ? 'Pipeline hit a snag'
        : finished ? 'Audit complete'
            : currentVector ? `Weaponizing ${currentVector}`
                : activeStage ? `${activeStage.label} at work`
                    : 'Spinning up the agents';
    const desc = errored ? 'Something interrupted the pipeline — check the mission log below.'
        : finished ? 'Audit complete — exploits proven against the live contract, findings verified by the gatekeeper, a hardened contract and PDF report generated.'
            : activeStage ? STAGE_DESC[activeStage.key]
                : 'Preparing the six-agent audit pipeline — static analysis, AI reasoning, a deterministic gatekeeper, and live exploitation.';

    return (
        <div className="space-y-5">
            {/* Hero */}
            <div className="relative overflow-hidden rounded-2xl border border-border bg-gradient-to-br from-surface to-background p-6 md:p-7">
                <div className="flex flex-col sm:flex-row items-center gap-6">
                    <ScannerRing pct={pct} activeIcon={ActiveIcon} finished={finished} errored={errored}
                        label={activeStage ? STAGE_LABEL[activeStage.key] : 'analysing'} />
                    <div className="min-w-0 flex-1 text-center sm:text-left">
                        <div className="flex items-center justify-center sm:justify-start gap-2 mb-1.5">
                            <span className="w-2 h-2 rounded-full bg-alert animate-pulse" />
                            <span className="text-[10px] font-mono uppercase tracking-widest text-muted">{finished ? 'done' : 'live'} · {elapsed}s{activeStage ? ` · ${activeStage.label}` : ''}</span>
                        </div>
                        <motion.h2 key={headline} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }}
                            className="text-2xl md:text-3xl font-bold text-white tracking-tight">{headline}</motion.h2>
                        <motion.p key={desc} initial={{ opacity: 0 }} animate={{ opacity: 1 }}
                            className="text-sm text-gray-400 mt-2 leading-relaxed max-w-2xl mx-auto sm:mx-0 min-h-[2.5em]">{desc}</motion.p>
                        <p className="text-xs text-muted font-mono mt-2.5 flex items-center justify-center sm:justify-start gap-1.5">
                            <span className="w-1.5 h-1.5 rounded-full bg-secondary" /> {contract || 'contract.sol'}
                        </p>
                        <div className="mt-4 flex flex-wrap justify-center sm:justify-start gap-2">
                            <Pill tone="text-sky-400 bg-sky-500/10" icon={Bug} v={stats.issues} label="flagged" />
                            <Pill tone="text-violet-400 bg-violet-500/10" icon={BrainCircuit} v={stats.logic} label="logic" />
                            <Pill tone="text-emerald-400 bg-emerald-500/10" icon={Crosshair} v={stats.confirmed} label="confirmed" />
                            <Pill tone="text-amber-400 bg-amber-500/10" icon={Ban} v={stats.rejected} label="blocked" />
                        </div>
                    </div>
                </div>
            </div>

            {/* Agents */}
            <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-3">
                {stages.map((s, i) => <AgentChip key={s.key} stage={s} i={i} />)}
            </div>

            {/* Mission log (narrative only) */}
            <div className="rounded-2xl border border-border bg-[#060a11] overflow-hidden">
                <div className="flex items-center gap-2 px-4 py-2.5 border-b border-border bg-surface/40">
                    <ScrollText size={14} className="text-secondary" />
                    <span className="text-xs font-mono text-muted">live mission log</span>
                    <span className="ml-auto flex items-center gap-1.5 text-[10px] font-mono text-muted">
                        <span className="w-1.5 h-1.5 rounded-full bg-alert animate-pulse" /> streaming
                    </span>
                </div>
                <div ref={feedRef} className="h-80 overflow-y-auto custom-scrollbar p-4">
                    <div className="space-y-2">
                        {events.length === 0 && <div className="text-muted text-sm animate-pulse flex items-center gap-2"><Radar size={16} className="animate-spin" /> Booting the audit engine…</div>}
                        <AnimatePresence initial={false}>
                            {events.map((e) => {
                                const Icon = NARR_ICONS[e.icon] || Search;
                                return (
                                    <motion.div key={e.id} layout initial={{ opacity: 0, x: -12 }} animate={{ opacity: 1, x: 0 }}
                                        className={`flex items-start gap-3 rounded-lg px-3 py-2 ${e.big ? 'bg-emerald-500/10 border border-emerald-500/20' : ''}`}>
                                        <div className={`mt-0.5 ${TONE[e.tone] || 'text-gray-300'}`}>
                                            <Icon size={e.big ? 18 : 15} className={e.icon === 'loader' ? 'animate-spin' : ''} />
                                        </div>
                                        <div className={`flex-1 ${e.big ? 'text-sm font-bold text-white' : 'text-[13px] text-gray-200'}`}>{e.title}</div>
                                        <span className="text-[10px] font-mono text-gray-600 mt-1 shrink-0">{e.t}s</span>
                                    </motion.div>
                                );
                            })}
                        </AnimatePresence>
                    </div>
                </div>
            </div>
        </div>
    );
}

function useCountUp(value, dur = 450) {
    const [n, setN] = useState(value);
    const ref = useRef(value);
    useEffect(() => {
        const from = ref.current, to = value;
        if (from === to) return;
        let raf, t0;
        const step = (t) => {
            if (!t0) t0 = t;
            const p = Math.min(1, (t - t0) / dur);
            setN(Math.round(from + (to - from) * (1 - (1 - p) * (1 - p))));
            if (p < 1) raf = requestAnimationFrame(step);
            else ref.current = to;
        };
        raf = requestAnimationFrame(step);
        return () => cancelAnimationFrame(raf);
    }, [value, dur]);
    return n;
}

function Pill({ tone, icon: Icon, v, label }) {
    const n = useCountUp(v);
    return (
        <motion.span animate={n !== v ? {} : { scale: v > 0 ? [1, 1.12, 1] : 1 }}
            className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold tabular-nums ${tone}`}>
            <Icon size={13} /> {n} <span className="opacity-60 font-normal">{label}</span>
        </motion.span>
    );
}
