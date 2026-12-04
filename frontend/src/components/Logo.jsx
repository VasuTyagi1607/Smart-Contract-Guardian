import React from 'react';
import { motion, useReducedMotion } from 'framer-motion';

// Guardian mark: a pointy-top hexagon (blockchain) with glowing vertex nodes,
// a faint inner hexagon, and a shield + check at the core. Cyan->emerald gradient,
// a breathing glow, and a slow-rotating node ring.
export default function Logo({ size = 42 }) {
    const reduce = useReducedMotion();
    // pointy-top hexagon vertices (center 24,24, r=21)
    const V = [[24, 3], [42.2, 13.5], [42.2, 34.5], [24, 45], [5.8, 34.5], [5.8, 13.5]];
    const hex = (r) => {
        const pts = [[24, 24 - r], [24 + r * 0.866, 24 - r * 0.5], [24 + r * 0.866, 24 + r * 0.5],
        [24, 24 + r], [24 - r * 0.866, 24 + r * 0.5], [24 - r * 0.866, 24 - r * 0.5]];
        return 'M' + pts.map((p) => `${p[0].toFixed(1)} ${p[1].toFixed(1)}`).join(' L') + ' Z';
    };
    return (
        <motion.div
            style={{ width: size, height: size, display: 'inline-flex' }}
            animate={reduce ? {} : {
                filter: [
                    'drop-shadow(0 0 4px rgba(56,189,248,0.5))',
                    'drop-shadow(0 0 11px rgba(52,211,153,0.7))',
                    'drop-shadow(0 0 4px rgba(56,189,248,0.5))',
                ],
            }}
            transition={{ duration: 3.4, repeat: Infinity, ease: 'easeInOut' }}
        >
            <svg width={size} height={size} viewBox="0 0 48 48" fill="none" aria-label="Smart Contract Guardian">
                <defs>
                    <linearGradient id="scg-grad" x1="0" y1="0" x2="1" y2="1">
                        <stop offset="0" stopColor="#38bdf8" />
                        <stop offset="0.55" stopColor="#22d3ee" />
                        <stop offset="1" stopColor="#34d399" />
                    </linearGradient>
                </defs>
                {/* outer hexagon */}
                <path d={hex(21)} stroke="url(#scg-grad)" strokeWidth="2.4" fill="rgba(56,189,248,0.05)" strokeLinejoin="round" />
                {/* faint inner hexagon */}
                <path d={hex(13.5)} stroke="url(#scg-grad)" strokeWidth="1" opacity="0.35" strokeLinejoin="round" />
                {/* slowly rotating vertex-node ring */}
                <motion.g
                    style={{ transformOrigin: '24px 24px' }}
                    animate={reduce ? {} : { rotate: 360 }}
                    transition={{ duration: 26, repeat: Infinity, ease: 'linear' }}
                >
                    {V.map(([x, y], i) => (
                        <circle key={i} cx={x} cy={y} r="1.7" fill="url(#scg-grad)" />
                    ))}
                </motion.g>
                {/* shield + check at the core */}
                <path d="M24 15 30.5 17.6 V24 C30.5 28 27.8 30.4 24 31.6 C20.2 30.4 17.5 28 17.5 24 V17.6 Z"
                    fill="url(#scg-grad)" fillOpacity="0.16" stroke="url(#scg-grad)" strokeWidth="1.5" strokeLinejoin="round" />
                <path d="M21.2 23.6 23.4 25.8 27 21.4" stroke="url(#scg-grad)" strokeWidth="2.1"
                    strokeLinecap="round" strokeLinejoin="round" />
            </svg>
        </motion.div>
    );
}
