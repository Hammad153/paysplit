import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';

const WEB_URL = process.env.WEB_URL ?? 'http://localhost:3100';
const REQUIRE_SERVER = process.env.E2E_REQUIRE_SERVER === '1';

const REQUIRED_ROUTES = [
  'app/page.tsx',
  'app/auth/sign-in/page.tsx',
  'app/auth/sign-up/page.tsx',
  'app/(app)/dashboard/page.tsx',
  'app/(app)/destinations/page.tsx',
  'app/(app)/rules/page.tsx',
  'app/(app)/splits/page.tsx',
  'app/(app)/transactions/page.tsx',
  'app/(app)/settings/page.tsx',
  'app/admin/sign-in/page.tsx',
];

test('required App Router pages exist', () => {
  for (const rel of REQUIRED_ROUTES) {
    const full = path.join(process.cwd(), rel);
    assert.ok(fs.existsSync(full), `Missing route file: ${rel}`);
  }
});

test('web server responds on public routes when running', async (t) => {
  let reachable = false;
  try {
    const probe = await fetch(WEB_URL, { signal: AbortSignal.timeout(2000) });
    reachable = probe.status < 500;
  } catch {
    reachable = false;
  }

  if (!reachable) {
    if (REQUIRE_SERVER) {
      assert.fail(`Web server is not reachable at ${WEB_URL}`);
    }
    t.skip(`Web server not running at ${WEB_URL}; skipping live HTTP smoke checks`);
    return;
  }

  for (const route of ['/', '/auth/sign-in', '/auth/sign-up', '/admin/sign-in']) {
    const res = await fetch(`${WEB_URL}${route}`, { signal: AbortSignal.timeout(5000) });
    assert.equal(res.status, 200, `Expected 200 for ${route}, got ${res.status}`);
    const html = await res.text();
    assert.match(html, /PaySplit/i, `Expected PaySplit content on ${route}`);
  }
});
