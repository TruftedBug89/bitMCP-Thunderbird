import { createInterface } from 'node:readline';
import { once } from 'node:events';
import { forward } from './transport.js';
import { server } from './protocol.js';

const handle = server(forward);
for await (const line of createInterface({ input: process.stdin, crlfDelay: Infinity })) {
  if (!line.trim()) continue;
  const response = await handle(line);
  if (response && !process.stdout.write(JSON.stringify(response) + '\n')) await once(process.stdout, 'drain');
}
