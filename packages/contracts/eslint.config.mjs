import { baseConfig, globals, tseslint } from '../../eslint.config.base.mjs';

export default tseslint.config(...baseConfig(import.meta.dirname), { files: ['**/*.ts'], languageOptions: { globals: globals.node } });
