// flat config for eslint 9+; eslint-config-next 16 ships flat-config arrays
// that we spread directly, with project-specific ignores layered on top.
import nextCoreWebVitals from "eslint-config-next/core-web-vitals";

const config = [
  ...nextCoreWebVitals,
  {
    rules: {
      "react-hooks/set-state-in-effect": "off",
      "react-hooks/immutability": "off",
    },
  },
  {
    ignores: [".next/**", "node_modules/**", "out/**", "data/**", "public/**", "scripts/**"],
  },
];

export default config;
