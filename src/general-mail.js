import { randomBytes } from 'node:crypto';

const headerKeys = { from: 'author', to: 'recipients', cc: 'ccList', subject: 'subject', date: 'date' };
const tagKey = /^[a-zA-Z0-9_$.\-&+!']+$/;

function page(rows, offset, project) {
  if (!Array.isArray(rows)) throw Error('Invalid list');
  const end = offset + 8;
  return { items: rows.slice(offset, end).map(project), ...(end < rows.length && { nextOffset: end }) };
}

export function generalMail(refs, invoke, result) {
  const folders = new Map();
  const session = randomBytes(4).toString('hex');
  let serial = 0;
  function folderRef(path) {
    if (typeof path !== 'string' || !path) throw Error('Missing folder path');
    for (const [ref, existing] of folders) if (existing === path) return ref;
    if (folders.size >= 128) folders.delete(folders.keys().next().value);
    const ref = 'f' + session + '-' + (++serial).toString(36);
    folders.set(ref, path);
    return ref;
  }
  async function get(id, ref, project) {
    const target = refs.get(ref);
    if (!target) return result({ error: 'Unknown message reference. Search again.' }, true);
    const data = await invoke(id, 'getMessage', { ...target, bodyFormat: 'text', saveAttachments: false, includeInlineImages: false });
    return result(project(data));
  }
  async function update(id, args, mode) {
    const move = mode === 'move';
    const destination = move ? folders.get(args.folder) : undefined;
    if (move && !destination) return result({ error: 'Unknown folder. Run listFolders again.' }, true);
    let change;
    if (move) change = { moveTo: destination };
    else if (mode === 'read') change = { read: args.read };
    else {
      if (!args.addTags?.length && !args.removeTags?.length && args.flagged === undefined) {
        return result({ error: 'Specify addTags, removeTags, or flagged.' }, true);
      }
      if ([...(args.addTags ?? []), ...(args.removeTags ?? [])].some(tag => !tagKey.test(tag))) {
        return result({ error: 'Invalid Thunderbird tag key.' }, true);
      }
      change = {
        ...(args.addTags && { addTags: args.addTags }),
        ...(args.removeTags && { removeTags: args.removeTags }),
        ...(args.flagged !== undefined && { flagged: args.flagged }),
      };
    }
    const targets = args.refs.map(ref => refs.get(ref));
    if (targets.some(target => !target)) return result({ error: 'Unknown message reference. Search again.' }, true);
    const outcomes = [];
    for (const [i, target] of targets.entries()) {
      const ref = args.refs[i];
      if (move && target.folderPath === destination) {
        outcomes.push({ ref, status: 'alreadyInFolder' });
        continue;
      }
      try {
        const data = await invoke(id, 'updateMessage', { ...target, ...change });
        if (data.success !== true || data.updated !== 1) throw Error('Unconfirmed update');
        if (move) refs.remove(ref);
        outcomes.push({ ref, status: move ? 'moveRequested' : 'updated' });
      } catch {
        if (move) refs.remove(ref);
        outcomes.push({ ref, status: 'unconfirmed' });
        return result({ outcomes, unattempted: args.refs.slice(i + 1), hint: 'Check the mailbox before retrying.' }, true);
      }
    }
    return result({ outcomes });
  }

  const map = new Map([
    ['draftNewMail', async (id, args) => {
      const data = await invoke(id, 'sendMail', { ...args, isHtml: false, skipReview: false });
      return data.success === true ? result({ opened: true }) : result({ error: 'Compose window unconfirmed.' }, true);
    }],
    ['listFolders', async (id, args) => {
      const rows = await invoke(id, 'listFolders', { format: 'objects' });
      const parents = [];
      const paths = rows.map(row => {
        parents.splice(row.depth);
        parents.push(String(row.name).slice(0, 96));
        return parents.join(' / ').slice(-256);
      });
      const start = args.offset ?? 0;
      return result(page(rows, start, (row, index) => ({
        folder: folderRef(row.path), name: paths[start + index], account: String(row.accountId).slice(0, 64),
        unread: row.unreadMessages, total: row.totalMessages,
      })));
    }],
    ['getMessageDetails', (id, args) => get(id, args.ref, data => {
      const headers = {};
      const truncated = [];
      for (const field of args.fields) {
        const value = data[headerKeys[field]];
        headers[field] = typeof value === 'string' ? value.slice(0, 512) : null;
        if (typeof value === 'string' && value.length > 512) truncated.push(field);
      }
      return { headers, ...(truncated.length > 0 && { truncated }) };
    })],
    ['listAttachments', (id, args) => get(id, args.ref, data => page(data.attachments, args.offset ?? 0, att => ({
      name: String(att.name ?? '').slice(0, 160), contentType: String(att.contentType ?? '').slice(0, 96),
      size: Number.isSafeInteger(att.size) && att.size >= 0 ? att.size : null,
    })))],
    ['setReadState', (id, args) => update(id, args, 'read')],
    ['moveMessages', (id, args) => update(id, args, 'move')],
    ['setTags', (id, args) => update(id, args, 'tags')],
  ]);
  map.resolveFolder = key => folders.get(key);
  map.findFolderRef = path => {
    for (const [ref, existing] of folders) if (existing === path) return ref;
    return undefined;
  };
  return map;
}
