import assert from 'node:assert/strict';
import { once } from 'node:events';
import http from 'node:http';
import test from 'node:test';

test('Vi tool discovery and scenario defaults agree with the JSON API', async t => {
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
  const origin = 'http://127.0.0.1:' + server.address().port + '/vi-mcp';
  async function post(path, body, expected = 200) {
    const response = await fetch(origin + path, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream' },
      body: JSON.stringify(body)
    });
    assert.equal(response.status, expected);
    return response.json();
  }
  const rpc = (method, params) => post('/mcp', { jsonrpc: '2.0', method, params, id: 1 });
  const { result: { tools } } = await rpc('tools/list', {});
  assert.equal(tools.length, 5);
  for (const tool of tools) assert.equal(tool.inputSchema.additionalProperties, false, tool.name);
  const name = 'calculate_probability_scenario';
  const schema = tools.find(t => t.name === name).inputSchema;
  assert.deepEqual([...schema.required].sort(), ['contracts', 'entryPrice', 'scenarioPrices']);
  assert.equal(schema.properties.scenarioPrices.maxItems, 12);
  const input = { contracts: 3, entryPrice: 0.1, scenarioPrices: [0, 0.5, 1] };
  const expected = await post('/api/scenario', { ...input, entryCostUsd: 0, exitCostUsd: 0 });
  assert.deepEqual(await post('/api/scenario', input), expected);
  const result = await rpc('tools/call', { name, arguments: input });
  assert.deepEqual(result.result.structuredContent, expected);
  const unexpected = await rpc('tools/call', { name, arguments: { ...input, unknown: true } });
  assert.ok(unexpected.result?.isError || unexpected.error?.code === -32602);
  for (const extra of [{ contracts: 0 }, { entryPrice: 2 }, { scenarioPrices: [] }, { unknown: true }]) {
    assert.deepEqual(await post('/api/scenario', { ...input, ...extra }, 400), { error: 'invalid_input' });
  }
});
