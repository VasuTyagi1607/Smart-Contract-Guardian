import React, { useRef, useEffect } from 'react';

// Hexagon honeycomb (matching the logo) with a slow radial "heartbeat": a ring of
// light expands from the centre of the screen outward, lighting each hex as it
// passes and letting it fade back dark, then rests and pulses again.
export default function BackgroundFX() {
    const ref = useRef(null);
    useEffect(() => {
        const canvas = ref.current;
        if (!canvas) return;
        const ctx = canvas.getContext('2d');
        const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
        const DPR = Math.min(window.devicePixelRatio || 1, 2);
        const R = 32;
        const HW = 1.5 * R, HH = Math.sqrt(3) * R;
        let W = 0, H = 0, cells = [], maxDist = 1, raf = 0;

        const hexPath = (cx, cy) => {
            ctx.beginPath();
            for (let i = 0; i < 6; i++) {
                const a = (Math.PI / 180) * (60 * i);
                const x = cx + R * Math.cos(a), y = cy + R * Math.sin(a);
                i ? ctx.lineTo(x, y) : ctx.moveTo(x, y);
            }
            ctx.closePath();
        };
        const resize = () => {
            W = canvas.clientWidth; H = canvas.clientHeight;
            canvas.width = W * DPR; canvas.height = H * DPR;
            ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
            const cx0 = W / 2, cy0 = H / 2;
            const cols = Math.ceil(W / HW) + 2, rows = Math.ceil(H / HH) + 2;
            cells = [];
            for (let c = 0; c < cols; c++) {
                for (let r = 0; r < rows; r++) {
                    const x = c * HW, y = r * HH + (c % 2 ? HH / 2 : 0);
                    cells.push({ x, y, dist: Math.hypot(x - cx0, y - cy0) });
                }
            }
            maxDist = Math.hypot(W, H) / 2;
        };

        const PERIOD = 7000;      // ms per heartbeat (very slow)
        const EXPAND = 0.78;      // fraction of period the ring expands; rest = pause
        const draw = (t) => {
            ctx.clearRect(0, 0, W, H);
            // faint honeycomb base
            ctx.lineWidth = 1; ctx.strokeStyle = 'rgba(120,165,210,0.07)';
            for (const cell of cells) { hexPath(cell.x, cell.y); ctx.stroke(); }

            // a gentle ring of light that eases out from the centre
            const phase = (t % PERIOD) / PERIOD;
            const wave = phase < EXPAND ? (phase / EXPAND) * (maxDist * 1.1) : maxDist * 2;
            const band = maxDist * 0.24;                 // wider, softer front
            // fade the whole pulse in at the start and out at the end so nothing snaps
            const env = phase < EXPAND
                ? Math.sin((phase / EXPAND) * Math.PI)   // 0 -> 1 -> 0 across the expansion
                : 0;
            if (!reduce && env > 0.01) {
                for (const cell of cells) {
                    const d = cell.dist - wave;
                    const b = Math.exp(-(d * d) / (2 * band * band)) * env;
                    if (b < 0.03) continue;
                    const mix = Math.min(1, cell.dist / maxDist);     // cyan centre -> emerald edge
                    const rr = Math.round(90 + (52 - 90) * mix);
                    const gg = Math.round(200 + (211 - 200) * mix);
                    const bb = Math.round(235 + (153 - 235) * mix);
                    hexPath(cell.x, cell.y);
                    ctx.fillStyle = `rgba(${rr},${gg},${bb},${0.07 * b})`; ctx.fill();
                    ctx.strokeStyle = `rgba(${rr},${gg},${bb},${0.26 * b})`; ctx.lineWidth = 1.2; ctx.stroke();
                }
            }
            if (!reduce) raf = requestAnimationFrame(draw);
        };

        resize();
        draw(0);
        window.addEventListener('resize', resize);
        return () => { cancelAnimationFrame(raf); window.removeEventListener('resize', resize); };
    }, []);
    return <canvas ref={ref} className="bg-fx" aria-hidden="true" />;
}
