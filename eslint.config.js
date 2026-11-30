import js from "@eslint/js";
import reactHooks from "eslint-plugin-react-hooks";
import tseslint from "typescript-eslint";

export default tseslint.config(
  {
    ignores: [
      "**/dist/**",
      "**/node_modules/**",
      "coverage/**",
      "e2e/screenshots/**",
      "data/eval/.cache/**",
      "playwright-report/**",
      "test-results/**",
      "blob-report/**",
      "**/.wrangler/**",
    ],
  },
  js.configs.recommended,
  tseslint.configs.recommended,
  {
    files: ["web/**/*.{ts,tsx}"],
    ...reactHooks.configs.flat.recommended,
  },
  {
    files: ["scripts/**/*.mjs", "data/eval/**/*.mjs"],
    languageOptions: {
      globals: {
        Buffer: "readonly",
        console: "readonly",
        process: "readonly",
      },
    },
  },
  {
    files: ["core/**/*.ts", "server/src/**/*.ts"],
    ignores: ["server/src/node/**", "server/src/index.ts", "**/*.test.ts"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            {
              group: ["node:*"],
              message: "Node built-ins stay in server/src/node and the Node entry.",
            },
          ],
        },
      ],
    },
  },
);
