import js from '@eslint/js'
import globals from 'globals'
import reactHooks from 'eslint-plugin-react-hooks'
import reactRefresh from 'eslint-plugin-react-refresh'
import { defineConfig, globalIgnores } from 'eslint/config'

export default defineConfig([
  // Browser profiles made by the browser checks (git-ignored; Edge puts its
  // own scripts there).
  globalIgnores(['dist', 'tools/browser-checks/.edge-profile-*/']),
  {
    files: ['**/*.{js,jsx}'],
    extends: [
      js.configs.recommended,
      reactHooks.configs.flat.recommended,
      reactRefresh.configs.vite,
    ],
    languageOptions: {
      parserOptions: { ecmaFeatures: { jsx: true } },
    },
  },
  {
    files: ['**/*.{js,jsx}'],
    ignores: ['backend/**'],
    languageOptions: {
      globals: globals.browser,
    },
  },
  {
    files: ['backend/**/*.{js,jsx}'],
    languageOptions: {
      globals: globals.node,
    },
  },
  {
    // Node scripts: W1 database test scripts and the browser checks.
    files: ['backend/**/*.mjs', 'tools/**/*.mjs'],
    extends: [js.configs.recommended],
    languageOptions: {
      globals: globals.node,
    },
  },
])
