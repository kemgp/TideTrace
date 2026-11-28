// ESLint for the whole repository (code health plan C2). Run with `npm run lint`; CI runs it on every pull request.
// Errors fail CI. Warnings are allowed for now and fixed over time.
import js from "@eslint/js";
import globals from "globals";
import reactHooks from "eslint-plugin-react-hooks";
import jsxA11y from "eslint-plugin-jsx-a11y";

const source = "**/*.{js,jsx,mjs,cjs}";

// Accessibility rules the existing code does not meet yet (28 Nov 2026). They warn until a follow-up pull request
// fixes them, then go back to errors. Every other jsx-a11y rule is an error now, so nothing new slips in.
const a11yToFix = [
  "anchor-is-valid",
  "click-events-have-key-events",
  "img-redundant-alt",
  "interactive-supports-focus",
  "label-has-associated-control",
  "media-has-caption",
  "no-autofocus",
  "no-noninteractive-element-interactions",
  "no-noninteractive-tabindex",
  "no-redundant-roles",
  "no-static-element-interactions",
];

export default [
  { ignores: ["**/node_modules/**", "**/dist/**", "coverage/**", "client/public/**", ".parked-dashboard-polish/**"] },
  js.configs.recommended,
  {
    files: [source],
    languageOptions: { ecmaVersion: "latest", sourceType: "module", parserOptions: { ecmaFeatures: { jsx: true } } },
    rules: {
      // Core ESLint does not see a component used only in JSX as "used". Capitalised names (components, React) are
      // therefore skipped, as in Vite's React template; `_` marks a deliberately unused value. A property taken out
      // with `{ omitted, ...rest }` only to leave it out of `rest` is fine.
      "no-unused-vars": [
        "error",
        {
          varsIgnorePattern: "^[A-Z_]",
          argsIgnorePattern: "^[A-Z_]",
          caughtErrors: "none",
          ignoreRestSiblings: true,
        },
      ],
    },
  },
  // The React app: browser globals, the two classic hook rules, and accessibility checks.
  {
    files: ["client/src/**/*.{js,jsx}"],
    ...jsxA11y.flatConfigs.recommended,
    languageOptions: { ...jsxA11y.flatConfigs.recommended.languageOptions, globals: globals.browser },
    plugins: { ...jsxA11y.flatConfigs.recommended.plugins, "react-hooks": reactHooks },
    rules: {
      ...jsxA11y.flatConfigs.recommended.rules,
      ...Object.fromEntries(a11yToFix.map((rule) => [`jsx-a11y/${rule}`, "warn"])),
      // `role` on our own components (for example <RequireRole role="user">) is a prop, not an ARIA role.
      "jsx-a11y/aria-role": ["error", { ignoreNonDOM: true }],
      "react-hooks/rules-of-hooks": "error",
      "react-hooks/exhaustive-deps": "warn",
    },
  },
  // Client tests run in jsdom under Node.
  { files: ["client/test/**/*.{js,jsx}"], languageOptions: { globals: { ...globals.browser, ...globals.node } } },
  // The API, scripts, SQL check runner and tool configs run in Node.
  {
    files: [
      "server/**/*.{js,mjs}",
      "scripts/**/*.{js,mjs}",
      "supabase/**/*.{js,mjs}",
      "*.{js,mjs,cjs}",
      "client/*.{js,mjs}",
    ],
    languageOptions: { globals: globals.node },
  },
];
