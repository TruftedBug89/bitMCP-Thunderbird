import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

test('real stdio entry point negotiates, pings and rejects removed tools offline', () => {
  const requests = [
    { id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18' } },
    { method: 'notifications/initialized' },
    { id: 2, method: 'ping' },
    { id: 3, method: 'tools/call', params: { name: 'sendMail', arguments: {} } },
  ];
  const child = spawnSync(process.execPath, [fileURLToPath(new URL('../src/server.js', import.meta.url))], {
    input: requests.map(req => JSON.stringify({ jsonrpc: '2.0', ...req })).join('\n') + '\n',
    encoding: 'utf8', env: { THUNDERBIRD_MCP_CONNECTION_FILE: 'nonexistent-fixture-path' }, timeout: 5000,
  });
  assert.equal(child.status, 0);
  assert.equal(child.stderr, '');
  const [init, ping, denied] = child.stdout.trim().split('\n').map(line => JSON.parse(line));
  assert.equal(init.result.serverInfo.name, 'bitMCP-Thunderbird');
  assert.equal(init.result.protocolVersion, '2025-06-18');
  assert.deepEqual(ping.result, {});
  assert.equal(denied.result.isError, true);
});
