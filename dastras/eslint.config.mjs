// ESLint for the API and shared packages. The web app has its own config (eslint-config-next).
import js from '@eslint/js';
import tseslint from 'typescript-eslint';

export default tseslint.config(
  { ignores: ['**/node_modules/**', '**/dist/**', 'apps/web/**', 'e2e/**', '**/*.config.*'] },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    rules: {
      '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_', varsIgnorePattern: '^_' }],
      'no-restricted-syntax': [
        'error',
        {
          // Spelled with a character class so this guard doesn't contain the banned word itself.
          selector: 'Literal[value=/\\bes[c]row\\b/i]',
          message: 'Never write that word. Say "Protected Payment" (CLAUDE.md rule 6).',
        },
      ],
    },
  },
);
