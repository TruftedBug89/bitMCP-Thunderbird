import { createRequire } from 'node:module';
import { mailService } from './mail.js';

const { version: serverVersion } = createRequire(import.meta.url)('../package.json');
const versions = ['2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05'];
export function server(forward) {
  const mail = mailService(forward);
  return async line => {
    let request;
    let id = null;
    const failure = (code, message) => ({ jsonrpc: '2.0', id, error: { code, message } });
    try { request = JSON.parse(line); } catch { return failure(-32700, 'Invalid JSON'); }
    if (!request || request.jsonrpc !== '2.0' || typeof request.method !== 'string') {
      return failure(-32600, 'Invalid request');
    }
    if (!Object.hasOwn(request, 'id')) return null;
    id = request.id;
    if (!(typeof id === 'string' || Number.isSafeInteger(id))) {
      id = null;
      return failure(-32600, 'Invalid request ID');
    }
    let result;
    try {
      switch (request.method) {
        case 'initialize': {
          const version = request.params?.protocolVersion;
          if (typeof version !== 'string') return failure(-32602, 'Missing protocol version');
          result = { protocolVersion: versions.includes(version) ? version : versions[0],
            capabilities: { tools: {} }, serverInfo: { name: 'bitMCP-Thunderbird', version: serverVersion } };
          break;
        }
        case 'ping': result = {}; break;
        case 'tools/list': result = await mail.list(id); break;
        case 'tools/call': result = await mail.call(id, request.params); break;
        default: return failure(-32601, 'Unknown method');
      }
    } catch {
      const hint = ['draftReply', 'draftNewMail'].includes(request.params?.name) ? ' Check the compose window before retrying.' : '';
      return failure(-32000, 'Thunderbird request failed. Check the extension and connection settings.' + hint);
    }
    return { jsonrpc: '2.0', id, result };
  };
}
