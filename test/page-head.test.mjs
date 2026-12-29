import assert from 'node:assert/strict';
import { once } from 'node:events';
import { readFile } from 'node:fs/promises';
import http from 'node:http';
import test from 'node:test';

test('HEAD serves landing page metadata only and leaves the API unchanged', async t => {
  const page = await readFile(new URL('../public/index.html', import.meta.url), 'utf8');
  // Run the real handler on a loopback port chosen by the OS.
  const create = http.createServer;
  let server;
  t.mock.method(http, 'createServer', (...args) => {
    server = create(...args);
    return server;
  });
  const { VI_PORT, VI_HOST } = process.env;
  t.after(() => {
    server?.close();
    server?.closeAllConnections();
    if (VI_PORT === undefined) delete process.env.VI_PORT;
    else process.env.VI_PORT = VI_PORT;
    if (VI_HOST === undefined) delete process.env.VI_HOST;
    else process.env.VI_HOST = VI_HOST;
  });
  process.env.VI_PORT = '0';
  process.env.VI_HOST = '127.0.0.1';
  await import('../src/node-server.mjs');
  if (!server.listening) await once(server, 'listening');
  const origin = 'http://127.0.0.1:' + server.address().port;
  for (const uri of ['/', '/vi-mcp', '/vi-mcp/', '/vi-mcp?source=check']) {
    const get = await fetch(origin + uri);
    assert.equal(get.status, 200);
    assert.equal(await get.text(), page);
    const head = await fetch(origin + uri, { method: 'HEAD' });
    assert.equal(head.status, 200);
    assert.equal((await head.arrayBuffer()).byteLength, 0);
    for (const key of ['content-type', 'cache-control', 'content-security-policy', 'x-content-type-options', 'referrer-policy', 'content-length']) {
      assert.ok(get.headers.get(key));
      assert.equal(head.headers.get(key), get.headers.get(key));
    }
    assert.equal(Number(head.headers.get('content-length')), Buffer.byteLength(page));
    const options = await fetch(origin + uri, { method: 'OPTIONS' });
    assert.equal(options.status, 204);
    for (const key of ['allow', 'access-control-allow-methods']) {
      assert.ok(options.headers.get(key).split(', ').includes('HEAD'));
    }
  }
  for (const uri of ['/vi-mcp/mcp', '/vi-mcp/api/brief', '/vi-mcp/api/scenario', '/vi-mcp/health']) {
    assert.equal((await fetch(origin + uri, { method: 'HEAD' })).status, 405);
    const options = await fetch(origin + uri, { method: 'OPTIONS' });
    assert.equal(options.headers.get('allow'), 'GET, POST, OPTIONS');
  }
});
