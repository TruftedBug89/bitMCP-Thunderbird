import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { randomBytes } from 'node:crypto';
import { requestLocal } from '../src/transport.js';

test('loopback transport accepts matching RPC replies and rejects mismatched IDs', async t => {
  const fixture = randomBytes(32).toString('hex');
  const mock = createServer(async (req, res) => {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const message = JSON.parse(Buffer.concat(chunks).toString());
    if (req.headers.authorization !== 'Bearer ' + fixture) {
      res.writeHead(403).end();
      return;
    }
    res.end(JSON.stringify({ jsonrpc: '2.0', id: message.id === 1 ? 1 : 0, result: {} }));
  });
  mock.listen(0, '127.0.0.1');
  await once(mock, 'listening');
  t.after(() => new Promise(resolve => { mock.close(resolve); mock.closeAllConnections(); }));
  const port = mock.address().port;
  const ping = id => ({ jsonrpc: '2.0', method: 'ping', id });
  assert.deepEqual((await requestLocal(ping(1), port, fixture)).result, {});
  await assert.rejects(requestLocal(ping(2), port, fixture), /Invalid response/);
  await assert.rejects(requestLocal(ping(1), port, 'invalid'), /Invalid connection/);
});
