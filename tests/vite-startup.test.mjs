import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import viteConfig from '../vite.config.js';

function localConfig(target) {
  const original = process.env.ROOF_API_PROXY;
  try {
    process.env.ROOF_API_PROXY = target;
    return viteConfig({ mode: 'development' });
  } finally {
    if (original === undefined) delete process.env.ROOF_API_PROXY;
    else process.env.ROOF_API_PROXY = original;
  }
}

test('the workspace imports React before registering lazy components', async () => {
  // Vite dev converts the CommonJS React import into a local binding in place.
  // A production bundle can hoist it and mask a temporal dead zone on startup.
  const source = await readFile(new URL('../src/ProtectedWorkspace.jsx', import.meta.url), 'utf8');
  const firstLazy = source.search(/\bReact\.lazy\s*\(/);
  if (firstLazy !== -1) {
    assert.match(source.slice(0, firstLazy), /import\s+React\b[^;]*from\s*['"]react['"]/);
  }
});

test('standalone dev and preview open the demo without redirecting protected routes', () => {
  const plugin = localConfig('').plugins.find(p => p.name === 'roofus-demo-landing');
  for (const configure of [plugin.configureServer, plugin.configurePreviewServer]) {
    let handler;
    configure({ middlewares: { use(fn) { handler = fn; } } });
    const run = (method, url) => {
      const calls = [];
      handler({ method, url }, {
        writeHead(status, headers) { calls.push([status, headers.Location]); },
        end() { calls.push('end'); },
      }, () => calls.push('next'));
      return calls;
    };
    assert.deepEqual(run('GET', '/'), [[302, '/demo'], 'end']);
    assert.deepEqual(run('HEAD', '/?local=1'), [[302, '/demo'], 'end']);
    assert.deepEqual(run('POST', '/'), ['next']);
    for (const path of ['/demo', '/workspace', '/auth/session', '/health', '/sign', '/pilot-history-verifier']) {
      assert.deepEqual(run('GET', path), ['next']);
    }
  }
});

test('configured local APIs retain the protected landing page and proxy', () => {
  const target = 'http://127.0.0.1:8787';
  const config = localConfig(target);
  assert.equal(config.plugins.some(p => p.name === 'roofus-demo-landing'), false);
  for (const server of [config.server, config.preview]) {
    assert.equal(server.proxy['/auth'].target, target);
  }
  assert.throws(() => localConfig('https://example.com'), /loopback/);
});
