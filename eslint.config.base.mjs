import js from '@eslint/js';
import globals from 'globals';
import tseslint from 'typescript-eslint';

export const ignores = ['**/dist/**', '**/.next/**', '**/coverage/**', '**/node_modules/**', '**/.turbo/**', '**/next-env.d.ts'];

/** Shared by every package: eslint recommended + typescript-eslint recommended. */
export function baseConfig(tsconfigRootDir) {
  return tseslint.config(
    { ignores },
    js.configs.recommended,
    ...tseslint.configs.recommended,
    {
      languageOptions: { parserOptions: { tsconfigRootDir } },
      rules: {
        '@typescript-eslint/no-unused-vars': ['warn', { argsIgnorePattern: '^_', varsIgnorePattern: '^_', caughtErrors: 'none' }],
        '@typescript-eslint/no-explicit-any': 'warn',
      },
    },
  );
}

export { globals, tseslint };
