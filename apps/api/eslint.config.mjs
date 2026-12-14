import { baseConfig, globals, tseslint } from '../../eslint.config.base.mjs';

export default tseslint.config(
  ...baseConfig(import.meta.dirname),
  {
    files: ['**/*.ts'],
    languageOptions: {
      globals: globals.node,
      // Type-aware rules need the compiler; test/ is outside tsconfig.json, so lint uses a wider project.
      parserOptions: { project: ['./tsconfig.eslint.json'] },
    },
    rules: {
      '@typescript-eslint/no-floating-promises': 'error',
      '@typescript-eslint/no-misused-promises': 'error',
    },
  },
);
