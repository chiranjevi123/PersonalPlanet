import globals from "globals";

export default [
  {
    ignores: ["build/**", "web/vendor/**", "node_modules/**", "test-results/**", "playwright-report/**"],
  },
  {
    files: ["web/*.js", "scripts/**/*.mjs", "e2e/**/*.mjs", "*.config.mjs"],
    languageOptions: {
      ecmaVersion: "latest",
      sourceType: "module",
      globals: { ...globals.browser, ...globals.node },
    },
    rules: {
      "no-undef": "error",
      "no-dupe-keys": "error",
      "no-duplicate-imports": "error",
      "no-unreachable": "error",
      "no-constant-condition": ["error", { checkLoops: false }],
      "no-cond-assign": "error",
      "no-self-assign": "error",
      "no-unused-vars": ["warn", { args: "none", caughtErrors: "none" }],
    },
  },
];
