import React from 'react';

// Small self-contained SVG helpers
const S = (p, w = 18, sw = 1.8) => (
    <svg width={w} height={w} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={sw} strokeLinecap="round" strokeLinejoin="round" dangerouslySetInnerHTML={{ __html: p }} />
);
const warnFlag = `<path d="M10.3 3.9 1.8 18.5A2 2 0 0 0 3.5 21.5h17A2 2 0 0 0 22.2 18.5L13.7 3.9a2 2 0 0 0-3.4 0z"/><path d="M12 9.5v4M12 17.3h.01"/>`;

export default function SectionDiagram({ kind, cap }) {
    return (
        <div className="dgm mb-5">
            {kind === 'findings' && (
                <div className="d-scan">
                    <div className="cl" style={{ width: '72%' }} />
                    <div className="cl bad" style={{ width: '88%' }}><span className="flag"><svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" dangerouslySetInnerHTML={{ __html: warnFlag }} /></span></div>
                    <div className="cl" style={{ width: '58%' }} />
                    <div className="cl bad" style={{ width: '80%' }}><span className="flag"><svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" dangerouslySetInnerHTML={{ __html: warnFlag }} /></span></div>
                    <div className="cl" style={{ width: '66%' }} />
                    <div className="beam" />
                </div>
            )}
            {kind === 'verification' && (
                <div className="d-verify">
                    <div className="rawcol">
                        <span className="rb" /><span className="rb fp" /><span className="rb" /><span className="rb fp" /><span className="rb" />
                    </div>
                    <div className="fun">{S('<path d="M3 4.5h18l-7 8.2V20l-4-2.2v-5.1z"/>', 22)}</div>
                    <div className="outcol">
                        <span className="keep">{S('<path d="M20 6 9 17l-5-5"/>', 11, 3)} kept</span>
                        <span className="drop">{S('<path d="M18 6 6 18M6 6l12 12"/>', 11, 3)} false positive</span>
                    </div>
                </div>
            )}
            {kind === 'logic' && (
                <div className="d-lens">
                    <div className="core">{S('<path d="M12 4.5a3.2 3.2 0 0 0-5.4 2.3A3 3 0 0 0 5 12a3 3 0 0 0 2.4 4.4A2.8 2.8 0 0 0 12 19z"/><path d="M12 4.5a3.2 3.2 0 0 1 5.4 2.3A3 3 0 0 1 19 12a3 3 0 0 1-2.4 4.4A2.8 2.8 0 0 1 12 19z"/><path d="M12 4.5V19"/>', 21, 1.7)}</div>
                    <span className="lz l0"><span className="d" />Storage</span>
                    <span className="lz l1"><span className="d" />State</span>
                    <span className="lz l2"><span className="d" />Access</span>
                    <span className="lz l3"><span className="d" />Economics</span>
                </div>
            )}
            {kind === 'gatekeeper' && (
                <div className="d-gate">
                    <span className="claim">"msg.sender.call()"</span>
                    <div className="gsh">{S('<path d="M12 3 5 5.8v5.2c0 4.3 3 7.4 7 9 4-1.6 7-4.7 7-9V5.8z"/><path d="m8.8 12 2.1 2.1 4.3-4.3"/>', 22)}</div>
                    <div className="verd">
                        <span className="vchip ok">{S('<path d="M20 6 9 17l-5-5"/>', 12, 3)}found in source</span>
                        <span className="vchip no">{S('<path d="M18 6 6 18M6 6l12 12"/>', 12, 3)}not found → rejected</span>
                    </div>
                </div>
            )}
            {kind === 'redteam' && (
                <div className="d-exp">
                    <div className="node atk">{S('<circle cx="12" cy="8" r="4.5"/><path d="M8.5 11.5 5 22l7-3 7 3-3.5-10.5"/>', 13, 2)} Attacker</div>
                    <div className="wire"><span className="shot" /></div>
                    <div className="node tgt">{S('<path d="M6 3h8l4 4v14H6z"/><path d="M14 3v4h4M9 13h6M9 17h4"/>', 13, 2)} withdraw()<span className="loop" /><span className="coin" /></div>
                    <span className="stamp">{S('<path d="M20 6 9 17l-5-5"/>', 12, 3)}PASS</span>
                </div>
            )}
            {kind === 'code' && (
                <div className="d-diff">
                    <div className="stack">
                        <div className="cr call">external call()</div>
                        <div className="cr state">balances -= amount</div>
                        <div className="cr keep">require(ok)</div>
                    </div>
                    <div className="lock">{S('<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/>', 17, 2)}</div>
                </div>
            )}
            <span className="cap">{cap}</span>
        </div>
    );
}
