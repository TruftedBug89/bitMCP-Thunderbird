import { readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

export async function forward(message) {
  const file = process.env.THUNDERBIRD_MCP_CONNECTION_FILE ||
    join(tmpdir(), 'thunderbird-mcp', 'connection.json');
  const { port, token } = JSON.parse(await readFile(file, 'utf8'));
  return requestLocal(message, port, token);
}

export async function requestLocal(message, port, token) {
  if (!Number.isInteger(port) || port < 1 || port > 65535 ||
      typeof token !== 'string' || !/^[0-9a-f]{64}$/.test(token)) throw Error('Invalid connection');
  const response = await fetch('http://127.0.0.1:' + port + '/', {
    method: 'POST', redirect: 'error', signal: AbortSignal.timeout(30000),
    headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token },
    body: JSON.stringify(message),
  });
  if (!response.ok) throw Error('Connection rejected');
  const chunks = [];
  let bytes = 0;
  for await (const chunk of response.body) {
    bytes += chunk.length;
    if (bytes > 16 * 1024 * 1024) throw Error('Response too large');
    chunks.push(chunk);
  }
  const reply = JSON.parse(Buffer.concat(chunks).toString('utf8'));
  if (reply.id !== message.id || reply.jsonrpc !== '2.0') throw Error('Invalid response');
  return reply;
}
