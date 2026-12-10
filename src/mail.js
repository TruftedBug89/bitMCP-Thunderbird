import { randomBytes } from 'node:crypto';
import { generalMail } from './general-mail.js';
import { tools, valid } from './catalog.js';

function references() {
  const session = randomBytes(4).toString('hex');
  let serial = 0;
  const entries = new Map();
  return {
    add(row) {
      if (!row?.id || typeof row.id !== 'string' || typeof row.folderPath !== 'string' || !row.folderPath) {
        throw Error('Invalid header');
      }
      for (const [key, target] of entries) {
        if (target.messageId === row.id && target.folderPath === row.folderPath) return key;
      }
      if (entries.size === 128) entries.delete(entries.keys().next().value);
      const key = session + '-' + (++serial).toString(36);
      entries.set(key, { messageId: row.id, folderPath: row.folderPath });
      return key;
    },
    remove: key => entries.delete(key),
    get: key => entries.get(key),
  };
}

function result(value, isError = false) {
  return { content: [{ type: 'text', text: JSON.stringify(value) }], ...(isError && { isError }) };
}

function locate(body, phrase, start) {
  const literal = phrase.replace(/[.*+?^$|[\]\\]/g, '\\$&');
  const matcher = new RegExp(literal, 'giu');
  matcher.lastIndex = start;
  const hit = matcher.exec(body);
  if (!hit) return { found: false };
  const end = hit.index + hit[0].length;
  const from = Math.max(0, hit.index - 160);
  return { found: true, matchOffset: hit.index, excerptOffset: from,
    excerpt: body.slice(from, end + 240), ...(end < body.length && { nextOffset: end }) };
}

export function mailService(forward) {
  const refs = references();
  async function invoke(id, name, args) {
    const response = await forward({ jsonrpc: '2.0', id, method: 'tools/call', params: { name, arguments: args } });
    if (response.error || response.result?.isError) throw Error('Tool declined');
    const data = JSON.parse(response.result.content[0].text);
    if (!data || data.error) throw Error('Tool failed');
    return data;
  }
  const general = generalMail(refs, invoke, result);
  return {
    async list(id) {
      const response = await forward({ jsonrpc: '2.0', id, method: 'tools/list' });
      const enabled = new Set(response.result.tools.map(tool => tool.name));
      return { tools: tools.filter(tool => enabled.has(tool.backend)).map(tool => tool.schema) };
    },
    async call(id, params) {
      const tool = tools.find(item => item.schema.name === params?.name);
      const args = params?.arguments === undefined ? {} : params.arguments;
      if (!tool || !valid(tool.schema.inputSchema, args)) return result({ error: 'Unknown tool or invalid arguments.' }, true);
      const name = tool.schema.name;
      if (general.has(name)) return general.get(name)(id, args);
      const start = args.offset ?? 0;
      const limit = args.limit ?? 3;
      let input;
      if (tool.backend === 'searchMessages') {
        input = { query: args.query ?? '', unreadOnly: args.unreadOnly ?? false };
        if (args.folder !== undefined) {
          const folderPath = general.resolveFolder(args.folder);
          if (!folderPath) return result({ error: 'Unknown folder. Run listFolders again.' }, true);
          input.folderPath = folderPath;
          if (args.includeSubfolders !== undefined) input.includeSubfolders = args.includeSubfolders;
        }
        for (const key of ['startDate', 'endDate', 'tag', 'flaggedOnly', 'sortOrder']) {
          if (args[key] !== undefined) input[key] = args[key];
        }
        if (name === 'searchMailBodies') {
          if (!args.phrase.trim()) return result({ error: 'Enter search text.' }, true);
          input.query = args.phrase;
          input.searchBody = true;
        }
        if (name === 'countMail') input.countOnly = true;
        else Object.assign(input, { offset: start, maxResults: limit });
      } else {
        const target = refs.get(args.ref);
        if (!target) return result({ error: 'Unknown reference. Run findMail again.' }, true);
        input = name === 'draftReply'
          ? { ...target, body: args.body, replyAll: args.replyAll ?? false, skipReview: false }
          : { ...target, bodyFormat: 'text' };
      }
      let data;
      try { data = await invoke(id, tool.backend, input); }
      catch { return result({ error: 'Thunderbird could not confirm the operation.' }, true); }
      switch (name) {
        case 'countMail':
          if (!Number.isSafeInteger(data.count) || data.count < 0) throw Error('Invalid count');
          return result({ count: data.count });
        case 'searchMailBodies':
        case 'findMail': {
          const messages = data.messages.slice(0, limit).map(row => {
            const folder = general.findFolderRef(row.folderPath);
            return {
              ref: refs.add(row), from: String(row.author ?? '').slice(0, 96),
              subject: String(row.subject ?? '').slice(0, 144), date: String(row.date ?? '').slice(0, 24),
              ...(folder && { folder }),
              ...(typeof row.read === 'boolean' && { read: row.read }),
              ...(typeof row.flagged === 'boolean' && { flagged: row.flagged }),
              ...(Array.isArray(row.tags) && row.tags.length > 0 && { tags: row.tags.slice(0, 12).map(t => String(t).slice(0, 64)) }),
            };
          });
          return result({ messages, ...(data.hasMore && messages.length > 0 && { nextOffset: start + messages.length }) });
        }
        case 'draftReply':
          return data.success ? result({ opened: true }) : result({ error: 'Reply window unconfirmed.' }, true);
        default: {
          if (typeof data.body !== 'string') throw Error('Invalid message body');
          if (name === 'findInMessage') return result(locate(data.body, args.phrase, start));
          const end = start + (args.length ?? 1200);
          return result({ excerpt: data.body.slice(start, end), ...(end < data.body.length && { nextOffset: end }),
            ...(data.bodyNote && { note: String(data.bodyNote).slice(0, 160) }) });
        }
      }
    },
  };
}
