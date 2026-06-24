import type { Config } from "tailwindcss";

const config: Config = {
  content: ["./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        // "holo" palette: cool indigo ground, cool bone text, iridescent accent.
        // deliberately divergent from my other projects (no warm-black + gold).
        void: "#030307",
        ink: "#07070d",
        panel: "#0f0f18",
        edge: "#1e1b30",
        bone: "#f4f3fb",
        mute: "#777196",
        iris: "#8b7bff",
        iris2: "#67e8f9",
        // grading-company accents, also computed per-card in lib/grades.
        psa: "#c8202f",
        cgc: "#1f7fd6",
        bgs: "#c9a227",
      },
      fontFamily: {
        display: ["var(--font-display)", "ui-sans-serif", "system-ui", "sans-serif"],
        sans: ["var(--font-sans)", "ui-sans-serif", "system-ui", "sans-serif"],
        mono: ["var(--font-mono)", "ui-monospace", "monospace"],
      },
      letterSpacing: {
        ultra: "0.42em",
      },
    },
  },
  plugins: [],
};

export default config;
