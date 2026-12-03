import React, { useState } from 'react';
import ReactMarkdown from 'react-markdown';
import { Prism as SyntaxHighlighter } from 'react-syntax-highlighter';
import { vscDarkPlus } from 'react-syntax-highlighter/dist/esm/styles/prism';
import { Terminal, Copy, Check, ChevronDown, ChevronUp, Swords, ShieldAlert, ShieldQuestion, Play, FileText } from 'lucide-react';
import ExploitSimulation from './ExploitSimulation';

// Read the verdict the exploiter embeds as "<!--STATUS:CONFIRMED-->".
function statusOf(content) {
    const m = /<!--STATUS:([A-Z ]+)-->/.exec(content || '');
    return m ? m[1].trim() : null;
}

function StatusBadge({ status, size = 'sm' }) {
    if (!status) return null;
    const map = {
        CONFIRMED: { cls: 'text-emerald-400 bg-emerald-500/10 border-emerald-500/30', icon: ShieldAlert, label: 'Exploit Confirmed' },
        UNCONFIRMED: { cls: 'text-amber-400 bg-amber-500/10 border-amber-500/30', icon: ShieldQuestion, label: 'Unconfirmed' },
        'NOT EXECUTED': { cls: 'text-gray-400 bg-gray-500/10 border-gray-500/30', icon: ShieldQuestion, label: 'Not executed' },
    };
    const s = map[status] || map['NOT EXECUTED'];
    const Icon = s.icon;
    return (
        <span className={`inline-flex items-center gap-1 rounded-full border ${s.cls} ${size === 'sm' ? 'text-[9px] px-1.5 py-0.5' : 'text-xs px-2 py-1'}`}>
            <Icon size={size === 'sm' ? 10 : 13} /> {s.label}
        </span>
    );
}

const mdComponents = {
    code({ inline, className, children, ...props }) {
        const match = /language-(\w+)/.exec(className || '');
        const text = String(children).replace(/\n$/, '');
        if (!inline && (match || text.includes('\n'))) {
            return (
                <SyntaxHighlighter
                    language={match ? match[1] : 'solidity'}
                    style={vscDarkPlus}
                    customStyle={{ margin: '0.5rem 0', borderRadius: 8, fontSize: 12.5, background: '#0d1117', border: '1px solid #21262d' }}
                >
                    {text}
                </SyntaxHighlighter>
            );
        }
        return <code className="px-1.5 py-0.5 rounded bg-white/10 text-rose-300 text-[0.85em] font-mono" {...props}>{children}</code>;
    },
};

export default function RedTeamTerminal({ manuals }) {
    const [isExpanded, setIsExpanded] = useState(true);
    const [activeManual, setActiveManual] = useState(0);
    const [copied, setCopied] = useState(false);
    const [view, setView] = useState('sim');   // sim | manual

    if (!manuals || manuals.length === 0) {
        return (
            <div className="p-12 text-center text-muted border border-dashed border-border rounded-xl">
                <Swords className="w-12 h-12 mx-auto mb-4 opacity-20" />
                <p>No exploit manuals generated.</p>
                <p className="text-xs mt-1">The Red Team only runs on Critical/High vulnerabilities.</p>
            </div>
        );
    }

    const active = manuals[activeManual];
    const copy = async () => {
        try {
            await navigator.clipboard.writeText(active?.content || '');
            setCopied(true);
            setTimeout(() => setCopied(false), 1500);
        } catch { /* clipboard unavailable */ }
    };

    return (
        <div className="border border-border rounded-xl overflow-hidden bg-surface transition-all duration-300">
            <button onClick={() => setIsExpanded(!isExpanded)} className="w-full flex items-center justify-between p-4 bg-background/60 hover:bg-background/80 transition-colors">
                <div className="flex items-center gap-3">
                    <div className="bg-red-500/10 p-2 rounded text-red-500 border border-red-500/20">
                        <Terminal size={18} />
                    </div>
                    <div className="text-left">
                        <h3 className="text-sm font-bold text-white">Red Team Exploit Manuals</h3>
                        <p className="text-xs text-muted">
                            {manuals.length} attack vector(s) · {manuals.filter(m => statusOf(m.content) === 'CONFIRMED').length} confirmed by forge
                        </p>
                    </div>
                </div>
                {isExpanded ? <ChevronUp size={20} className="text-muted" /> : <ChevronDown size={20} className="text-muted" />}
            </button>

            {isExpanded && (
                <div className="flex flex-col md:flex-row h-[560px] border-t border-border">
                    {/* Manual selector */}
                    <div className="w-full md:w-64 bg-background/40 border-b md:border-b-0 md:border-r border-border overflow-y-auto custom-scrollbar shrink-0">
                        {manuals.map((m, idx) => (
                            <button
                                key={idx}
                                onClick={() => setActiveManual(idx)}
                                className={`w-full text-left p-3 text-xs border-b border-border/50 hover:bg-white/5 transition-colors ${activeManual === idx ? 'bg-red-500/10 text-red-300 border-l-2 border-l-red-500' : 'text-muted'}`}
                            >
                                <div className="flex items-start gap-1">
                                    <span className="font-mono opacity-60">{String(idx + 1).padStart(2, '0')}</span>
                                    <span className="flex-1">{m.title}</span>
                                </div>
                                <div className="mt-1"><StatusBadge status={statusOf(m.content)} /></div>
                            </button>
                        ))}
                    </div>

                    {/* Content */}
                    <div className="flex-1 flex flex-col min-w-0 bg-[#0d1117]">
                        <div className="flex items-center justify-between gap-2 px-4 py-2 border-b border-border bg-surface/50">
                            <div className="flex items-center gap-1.5 min-w-0">
                                <button onClick={() => setView('sim')}
                                    className={`flex items-center gap-1.5 text-xs px-2.5 py-1 rounded transition-colors ${view === 'sim' ? 'bg-rose-500/15 text-rose-300 border border-rose-500/30' : 'text-muted hover:text-text border border-transparent'}`}>
                                    <Play size={12} /> Simulation
                                </button>
                                <button onClick={() => setView('manual')}
                                    className={`flex items-center gap-1.5 text-xs px-2.5 py-1 rounded transition-colors ${view === 'manual' ? 'bg-white/10 text-text border border-border' : 'text-muted hover:text-text border border-transparent'}`}>
                                    <FileText size={12} /> Manual
                                </button>
                                <StatusBadge status={statusOf(active?.content)} size="md" />
                            </div>
                            {view === 'manual' && (
                                <button onClick={copy} className="flex items-center gap-1.5 text-xs text-muted hover:text-white px-2 py-1 rounded hover:bg-white/5 transition-colors shrink-0">
                                    {copied ? <Check size={13} className="text-emerald-400" /> : <Copy size={13} />}
                                    {copied ? 'Copied' : 'Copy'}
                                </button>
                            )}
                        </div>
                        <div className="flex-1 overflow-y-auto custom-scrollbar p-4 md:p-6">
                            {view === 'sim' && active?.simulation
                                ? <ExploitSimulation sim={active.simulation} />
                                : <div className="prose prose-invert prose-sm max-w-none prose-headings:text-white prose-strong:text-white prose-a:text-blue-400">
                                    <ReactMarkdown components={mdComponents}>{(active?.content || '').replace(/<!--STATUS:[A-Z ]+-->/, '')}</ReactMarkdown>
                                </div>}
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
}
