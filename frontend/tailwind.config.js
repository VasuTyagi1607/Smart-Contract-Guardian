/** @type {import('tailwindcss').Config} */
export default {
    content: [
        "./index.html",
        "./src/**/*.{js,ts,jsx,tsx}",
    ],
    theme: {
        extend: {
            colors: {
                background: '#070b12',   // deep blue-biased ink
                surface: '#0d1522',      // panel
                border: '#1a2636',       // hairline
                primary: '#34d399',      // emerald — success / confirmed
                alert: '#fb7185',        // rose — critical
                secondary: '#38bdf8',    // cyan — active / accent / actions
                text: '#dce5f2',
                muted: '#6b7f98',
            },
            fontFamily: {
                mono: ['ui-monospace', 'SFMono-Regular', 'SF Mono', 'Menlo', 'Consolas', 'Liberation Mono', 'monospace'],
                sans: ['Inter', 'system-ui', 'sans-serif'],
            }
        },
    },
    plugins: [
        require('@tailwindcss/typography'),
    ],
}
