import React from 'react';
import { motion, useReducedMotion } from 'framer-motion';
import {
    FileCode, Search, Flag, Filter, CheckCircle2, BrainCircuit, Bug,
    FileSearch, ShieldCheck, Skull, Swords, Flame, Wrench, ArrowRight,
} from 'lucide-react';

// One consistent visual language for every section: a left-to-right flow of three
// clearly-labelled icon steps. Dark cyber-ops panel with each step's own luminous
// accent colour (light glow on dark = the dark/light interplay) and a travelling pulse.
const FLOWS = {
    findings:     { tone: '#38bdf8', steps: [['Contract', FileCode], ['Slither scan', Search], ['Flagged', Flag]] },
    verification: { tone: '#22d3ee', steps: [['Raw flags', Filter], ['LLM filter', CheckCircle2], ['Verified', ShieldCheck]] },
    logic:        { tone: '#a78bfa', steps: [['Contract', FileCode], ['Four Lenses', BrainCircuit], ['Logic bugs', Bug]] },
    gatekeeper:   { tone: '#fbbf24', steps: [['Finding', FileSearch], ['Match source', ShieldCheck], ['Keep / reject', CheckCircle2]] },
    redteam:      { tone: '#fb7185', steps: [['Attacker', Skull], ['Foundry run', Swords], ['Proven', Flame]] },
    code:         { tone: '#34d399', steps: [['Vulnerable', Bug], ['Auto-fix', Wrench], ['Hardened', ShieldCheck]] },
};

export default function SectionDiagram({ kind, cap }) {
    const flow = FLOWS[kind] || FLOWS.findings;
    const t = flow.tone;
    const reduce = useReducedMotion();
    return (
        <div className="mb-5 rounded-xl p-4" style={{
            background: `radial-gradient(120% 140% at 0% 0%, ${t}14 0%, rgba(13,21,34,0) 45%), linear-gradient(180deg,#0e1726 0%,#0a111d 100%)`,
            border: `1px solid ${t}26`,
        }}>
            <div className="flex items-center gap-2.5 flex-wrap">
                {flow.steps.map(([label, Icon], i) => (
                    <React.Fragment key={label}>
                        <motion.div
                            className="flex items-center gap-2 rounded-lg px-3 py-2"
                            style={{ background: 'rgba(255,255,255,0.035)', border: `1px solid ${t}2e` }}
                            animate={reduce ? {} : {
                                borderColor: [`${t}2e`, `${t}80`, `${t}2e`],
                                boxShadow: [`0 0 0 0 ${t}00`, `0 0 14px -2px ${t}70`, `0 0 0 0 ${t}00`],
                            }}
                            transition={{ duration: 2.0, repeat: Infinity, delay: i * 0.55, ease: 'easeInOut' }}
                        >
                            <motion.span style={{ color: t, display: 'inline-flex', filter: `drop-shadow(0 0 4px ${t}99)` }}
                                animate={reduce ? {} : { scale: [1, 1.14, 1] }}
                                transition={{ duration: 2.0, repeat: Infinity, delay: i * 0.55, ease: 'easeInOut' }}>
                                <Icon size={18} strokeWidth={2.1} />
                            </motion.span>
                            <span className="text-[13px] font-semibold tracking-tight" style={{ color: '#e6edf6' }}>{label}</span>
                        </motion.div>
                        {i < flow.steps.length - 1 && (
                            <motion.span style={{ color: t, display: 'inline-flex' }}
                                animate={reduce ? {} : { x: [0, 4, 0], opacity: [0.35, 1, 0.35] }}
                                transition={{ duration: 2.0, repeat: Infinity, delay: i * 0.55 + 0.3, ease: 'easeInOut' }}>
                                <ArrowRight size={16} strokeWidth={2.6} />
                            </motion.span>
                        )}
                    </React.Fragment>
                ))}
            </div>
            <div className="text-[12px] mt-2.5 font-medium" style={{ color: '#7f8ea3' }}>{cap}</div>
        </div>
    );
}
