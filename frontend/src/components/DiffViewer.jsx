import React, { useMemo, useState } from 'react';
import ReactDiffViewer, { DiffMethod } from 'react-diff-viewer-continued';
import { FileCode2, Plus, Minus, Columns2, Rows3, ShieldCheck } from 'lucide-react';

// GitHub-dark diff palette (kept red/green — diff semantics people expect).
const styles = {
    variables: {
        dark: {
            diffViewerBackground: '#0d1117',
            diffViewerColor: '#c9d1d9',
            addedBackground: '#12261e',
            addedColor: '#aff5b4',
            removedBackground: '#25171c',
            removedColor: '#ffdcd7',
            wordAddedBackground: '#1f883d66',
            wordRemovedBackground: '#f8514966',
            addedGutterBackground: '#1b3027',
            removedGutterBackground: '#311921',
            gutterBackground: '#0d1117',
            gutterBackgroundDark: '#0d1117',
            gutterColor: '#6e7681',
            addedGutterColor: '#aff5b4',
            removedGutterColor: '#ffdcd7',
            codeFoldBackground: '#0d1522',
            codeFoldGutterBackground: '#0d1522',
            codeFoldContentColor: '#6b7f98',
            emptyLineBackground: '#0d1117',
            highlightBackground: '#1a2636',
            highlightGutterBackground: '#1a2636',
        },
    },
    line: { fontSize: '12.5px' },
    gutter: { minWidth: '42px', padding: '0 10px', fontSize: '11px', fontFamily: "'JetBrains Mono', monospace" },
    contentText: { fontFamily: "'JetBrains Mono', ui-monospace, monospace" },
    codeFoldGutter: { backgroundColor: '#0d1522' },
};

function countChanges(oldCode, newCode) {
    const norm = (s) => (s || '').replace(/\r\n/g, '\n').split('\n').map((l) => l.trimEnd());
    const oldLines = norm(oldCode), newLines = norm(newCode);
    const tally = (arr) => arr.reduce((m, l) => m.set(l, (m.get(l) || 0) + 1), new Map());
    const oldT = tally(oldLines); let added = 0;
    for (const l of newLines) { if (oldT.get(l)) oldT.set(l, oldT.get(l) - 1); else added += l.trim() ? 1 : 0; }
    const newT = tally(newLines); let removed = 0;
    for (const l of oldLines) { if (newT.get(l)) newT.set(l, newT.get(l) - 1); else removed += l.trim() ? 1 : 0; }
    return { added, removed };
}

export default function DiffViewer({ originalCode, fixedCode, fileName }) {
    const [split, setSplit] = useState(false);
    const ready = originalCode && fixedCode && !fixedCode.startsWith('// Fixed code not') && !fixedCode.startsWith('// No contract');
    const { added, removed } = useMemo(
        () => (ready ? countChanges(originalCode, fixedCode) : { added: 0, removed: 0 }),
        [originalCode, fixedCode, ready]
    );

    if (!ready) {
        return (
            <div className="p-12 text-center text-muted border border-dashed border-border rounded-2xl">
                <FileCode2 className="w-12 h-12 mx-auto mb-4 opacity-20" />
                <p>No refactored contract was generated.</p>
                <p className="text-xs mt-1">The Auto-Fixer only runs when verified bugs exist.</p>
            </div>
        );
    }

    const name = `Fixed_${fileName || 'Contract.sol'}`;

    return (
        <div className="rounded-2xl border border-border overflow-hidden bg-[#0d1117]">
            {/* GitHub-style file header */}
            <div className="flex flex-wrap items-center gap-3 px-4 py-3 bg-surface border-b border-border">
                <div className="flex items-center gap-2 min-w-0">
                    <FileCode2 size={16} className="text-secondary shrink-0" />
                    <span className="text-sm font-mono text-text truncate">{name}</span>
                    <span className="flex items-center gap-1.5 text-xs font-semibold px-2 py-0.5 rounded-full bg-primary/10 text-primary border border-primary/20">
                        <ShieldCheck size={12} /> hardened
                    </span>
                </div>

                <div className="ml-auto flex items-center gap-3">
                    <div className="flex items-center gap-2.5 text-xs font-mono tabular-nums">
                        <span className="flex items-center gap-1 text-emerald-400"><Plus size={13} />{added}</span>
                        <span className="flex items-center gap-1 text-rose-400"><Minus size={13} />{removed}</span>
                    </div>
                    {/* Unified / Split segmented control */}
                    <div className="flex rounded-lg border border-border overflow-hidden bg-background">
                        <SegBtn active={!split} onClick={() => setSplit(false)} icon={Rows3} label="Unified" />
                        <SegBtn active={split} onClick={() => setSplit(true)} icon={Columns2} label="Split" />
                    </div>
                </div>
            </div>

            <div className="max-h-[640px] overflow-auto custom-scrollbar text-sm diff-wrap">
                <ReactDiffViewer
                    oldValue={originalCode}
                    newValue={fixedCode}
                    splitView={split}
                    useDarkTheme
                    compareMethod={DiffMethod.WORDS}
                    showDiffOnly
                    extraLinesSurroundingDiff={4}
                    leftTitle={split ? 'Vulnerable' : undefined}
                    rightTitle={split ? 'Secured' : undefined}
                    styles={styles}
                    codeFoldMessageRenderer={(total) => (
                        <span className="text-xs text-muted font-mono">⋯ {total} unchanged lines ⋯</span>
                    )}
                />
            </div>
        </div>
    );
}

function SegBtn({ active, onClick, icon: Icon, label }) {
    return (
        <button onClick={onClick}
            className={`flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium transition-colors ${active ? 'bg-secondary/15 text-secondary' : 'text-muted hover:text-text hover:bg-white/5'}`}>
            <Icon size={14} /> {label}
        </button>
    );
}
