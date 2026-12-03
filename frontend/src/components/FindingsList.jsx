import React from 'react';
import { Prism as SyntaxHighlighter } from 'react-syntax-highlighter';
import { vscDarkPlus } from 'react-syntax-highlighter/dist/esm/styles/prism';
import { AlertCircle, AlertTriangle, Info, ShieldAlert, ShieldCheck, MapPin, Wrench } from 'lucide-react';

const SEVERITY_MAP = {
    Critical: { color: 'text-red-400 bg-red-500/10 border-red-500/30', stripe: 'bg-red-500', glow: 'shadow-[0_0_30px_-12px_rgba(248,81,73,0.5)]', icon: ShieldAlert, impact: 'Funds or contract integrity are at direct risk.' },
    High: { color: 'text-orange-400 bg-orange-500/10 border-orange-500/30', stripe: 'bg-orange-500', glow: 'shadow-[0_0_30px_-12px_rgba(251,146,60,0.4)]', icon: AlertTriangle, impact: 'Exploitable under realistic conditions with serious consequences.' },
    Medium: { color: 'text-yellow-400 bg-yellow-500/10 border-yellow-500/30', stripe: 'bg-yellow-500', glow: '', icon: AlertCircle, impact: 'Exploitable in specific conditions or with limited damage.' },
    Low: { color: 'text-sky-400 bg-sky-500/10 border-sky-500/30', stripe: 'bg-sky-500', glow: '', icon: Info, impact: 'Minor risk or defence-in-depth hardening.' },
    Informational: { color: 'text-gray-400 bg-gray-500/10 border-gray-500/30', stripe: 'bg-gray-500', glow: '', icon: Info, impact: 'No direct risk; code-quality or best-practice note.' },
};

// Map a Slither check name to an SWC registry entry + human category.
const SWC_RULES = [
    [/reentran/i, { swc: 'SWC-107', name: 'Reentrancy' }],
    [/access.?control|owner|authoriz|permission|unprotected|takeover/i, { swc: 'SWC-105', name: 'Access control / authorization' }],
    [/tx.?origin/i, { swc: 'SWC-115', name: 'Authorization via tx.origin' }],
    [/(suicidal|selfdestruct)/i, { swc: 'SWC-106', name: 'Unprotected selfdestruct' }],
    [/arbitrary-send/i, { swc: 'SWC-105', name: 'Unprotected ether withdrawal' }],
    [/unchecked-(transfer|send|lowlevel|call)/i, { swc: 'SWC-104', name: 'Unchecked call return value' }],
    [/(timestamp|block-other|weak-prng)/i, { swc: 'SWC-116', name: 'Block values as a proxy for time' }],
    [/delegatecall/i, { swc: 'SWC-112', name: 'Delegatecall to untrusted callee' }],
    [/(divide-before-multiply|arithmetic|overflow|underflow|tautolog)/i, { swc: 'SWC-101', name: 'Integer overflow / arithmetic' }],
    [/uninitialized/i, { swc: 'SWC-109', name: 'Uninitialized storage pointer' }],
    [/shadowing/i, { swc: 'SWC-119', name: 'State variable shadowing' }],
    [/incorrect-equality/i, { swc: 'SWC-132', name: 'Unexpected ether balance' }],
    [/locked-ether/i, { swc: 'SWC-', name: 'Locked ether' }],
    [/(controlled-array|assembly|low-level-calls|naming|solc-version|pragma)/i, { swc: '—', name: 'Code quality / best practice' }],
];

function classify(check) {
    const c = check || '';
    for (const [re, meta] of SWC_RULES) if (re.test(c)) return meta;
    return { swc: '—', name: 'General finding' };
}

function humanize(check) {
    if (!check) return 'Unnamed finding';
    return check.replace(/[-_]/g, ' ').replace(/\b\w/g, (m) => m.toUpperCase());
}

export default function FindingsList({ issues }) {
    const real = (issues || []).filter((i) => i && i.is_vulnerability !== false);

    if (real.length === 0) {
        return (
            <div className="p-12 text-center text-muted border border-dashed border-border rounded-xl">
                <ShieldCheck className="w-12 h-12 mx-auto mb-4 opacity-20" />
                <p>No static vulnerabilities confirmed by the Gatekeeper.</p>
            </div>
        );
    }

    return (
        <div className="space-y-6">
            {real.map((issue, idx) => {
                const severity = issue.true_impact || 'Medium';
                const style = SEVERITY_MAP[severity] || SEVERITY_MAP.Medium;
                const Icon = style.icon;
                const cat = classify(issue.original_check);
                const id = `SCG-${String(idx + 1).padStart(2, '0')}`;
                const confident = issue.confidence === 'Confident';

                return (
                    <div key={idx} className={`group relative flex bg-surface border border-border rounded-xl overflow-hidden transition-all hover:border-text/20 hover:-translate-y-0.5 ${style.glow}`}>
                        {/* Severity stripe */}
                        <div className={`w-1 shrink-0 ${style.stripe}`} />
                        <div className="flex-1 min-w-0">
                        {/* Header */}
                        <div className="flex items-start justify-between gap-4 p-5 bg-gradient-to-r from-background/60 to-transparent border-b border-border">
                            <div className="flex gap-4">
                                <div className={`p-2 rounded-lg h-fit ${style.color} border`}>
                                    <Icon size={20} />
                                </div>
                                <div>
                                    <div className="flex items-center gap-2 flex-wrap mb-1">
                                        <span className="font-mono text-xs text-muted">{id}</span>
                                        <h3 className="text-lg font-bold text-text">{humanize(issue.original_check)}</h3>
                                    </div>
                                    <div className="flex items-center gap-2 flex-wrap">
                                        <span className={`text-[10px] px-2 py-0.5 rounded-full border uppercase tracking-wide font-bold ${style.color}`}>{severity}</span>
                                        <span className={`text-[10px] px-2 py-0.5 rounded-full border uppercase tracking-wide ${confident ? 'text-emerald-400 bg-emerald-500/10 border-emerald-500/30' : 'text-amber-400 bg-amber-500/10 border-amber-500/30'}`}>
                                            {confident ? 'Gatekeeper Confirmed' : 'Manual Review'}
                                        </span>
                                        <span className="text-[10px] px-2 py-0.5 rounded-full border border-border text-muted font-mono">{cat.swc} · {cat.name}</span>
                                    </div>
                                </div>
                            </div>
                            <div className="flex items-center gap-1.5 text-xs font-mono text-muted border border-border px-3 py-1 rounded whitespace-nowrap">
                                <MapPin size={12} /> Line {issue.line_number ?? 'N/A'}
                            </div>
                        </div>

                        {/* Body */}
                        <div className="p-5 space-y-5">
                            <Field label="Description" body={issue.explanation || 'No description provided.'} />
                            <Field label="Impact" body={style.impact} />

                            {issue.code_citation && issue.code_citation !== 'N/A' && (
                                <div>
                                    <FieldLabel>Vulnerable Code</FieldLabel>
                                    <div className="rounded-lg overflow-hidden border border-border bg-[#0d1117]">
                                        <div className="px-4 py-2 bg-border/20 text-xs font-mono text-muted border-b border-border flex items-center justify-between">
                                            <span>Citation</span>
                                            <span>Solidity</span>
                                        </div>
                                        <SyntaxHighlighter language="solidity" style={vscDarkPlus} customStyle={{ margin: 0, fontSize: 13, background: 'transparent' }} wrapLongLines>
                                            {issue.code_citation}
                                        </SyntaxHighlighter>
                                    </div>
                                </div>
                            )}

                            {issue.remediation && (
                                <div className="bg-emerald-900/10 p-4 rounded-lg border border-emerald-900/30">
                                    <h4 className="flex items-center gap-1.5 text-emerald-400 text-sm font-bold mb-1"><Wrench size={14} /> Recommendation</h4>
                                    <p className="text-emerald-100/70 text-sm leading-relaxed">{issue.remediation}</p>
                                </div>
                            )}
                        </div>
                        </div>
                    </div>
                );
            })}
        </div>
    );
}

function FieldLabel({ children }) {
    return <h4 className="text-[11px] font-bold uppercase tracking-wider text-muted mb-1.5">{children}</h4>;
}

function Field({ label, body }) {
    return (
        <div>
            <FieldLabel>{label}</FieldLabel>
            <p className="text-sm text-gray-300 leading-relaxed">{body}</p>
        </div>
    );
}
