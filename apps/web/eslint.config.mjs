import nextPlugin from '@next/eslint-plugin-next';
import reactHooks from 'eslint-plugin-react-hooks';
import { baseConfig, globals, tseslint } from '../../eslint.config.base.mjs';

export default tseslint.config(
  ...baseConfig(import.meta.dirname),
  {
    files: ['**/*.{ts,tsx,mjs}'],
    languageOptions: { globals: { ...globals.browser, ...globals.node } },
    plugins: { '@next/next': nextPlugin, 'react-hooks': reactHooks },
    rules: {
      ...nextPlugin.configs.recommended.rules,
      ...nextPlugin.configs['core-web-vitals'].rules,
      ...reactHooks.configs.recommended.rules,
      // Intentional control-character rejection in input sanitising; not a defect.
      'no-control-regex': 'warn',
    },
  },
);
