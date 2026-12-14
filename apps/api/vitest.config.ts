import swc from 'unplugin-swc';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  plugins: [swc.vite({ module: { type: 'es6' } })],
  test: { include: ['src/**/*.spec.ts', 'test/**/*.e2e.ts'], testTimeout: 30_000, hookTimeout: 60_000, fileParallelism: false },
});
