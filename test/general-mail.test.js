import test from 'node:test';
import assert from 'node:assert/strict';
import { server } from '../src/protocol.js';

function setup() {
  const calls = [];
  const failures = new Set();
  const names = ['searchMessages', 'sendMail', 'getMessage', 'replyToMessage', 'listFolders', 'updateMessage'];
  const handle = server(async req => {
    if (req.method === 'tools/list') return { result: { tools: names.map(name => ({ name })) } };
    const { name, arguments: args } = req.params;
    calls.push({ name, args });
    if (failures.has(args.messageId)) throw Error('Fixture disconnect');
    let data;
    switch (name) {
      case 'searchMessages':
        data = { hasMore: true, messages: ['A', 'B', 'C'].map(id => ({
          id, folderPath: 'mock://inbox', subject: id, author: 'Fixture', date: '2026-01-01',
        })) };
        break;
      case 'getMessage':
        data = { author: 'a', ccList: 'c'.repeat(513), recipients: 'b', body: 'private fixture body',
          attachments: Array.from({ length: 10 }, (_, n) => ({
            name: 'file' + n, contentType: 'text/plain', size: n, filePath: 'private fixture path',
          })) };
        break;
      case 'listFolders':
        data = Array.from({ length: 9 }, (_, n) => ({
          path: 'mock://folder' + n, accountId: 'account1', depth: n === 8 ? 1 : 0,
          name: 'Folder' + n, unreadMessages: 1, totalMessages: 3,
        }));
        break;
      case 'sendMail': data = { success: true }; break;
      case 'updateMessage': data = { success: true, updated: 1 }; break;
      default: throw Error('Unexpected tool');
    }
    return { result: { content: [{ type: 'text', text: JSON.stringify(data) }] } };
  });
  const request = (method, params) => handle(JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }));
  const call = async (name, args) => {
    const reply = await request('tools/call', { name, arguments: args });
    return { value: JSON.parse(reply.result.content[0].text), failed: !!reply.result.isError };
  };
  return { calls, failures, request, call };
}

test('general catalog, indexed search and selective metadata', async () => {
  const { request, call, calls } = setup();
  assert.equal((await request('tools/list')).result.tools.length, 12);
  const hits = (await call('searchMailBodies', { phrase: 'delivery', offset: 2 })).value;
  assert.equal(hits.nextOffset, 5);
  assert.deepEqual(calls.at(-1).args, { query: 'delivery', unreadOnly: false, searchBody: true, offset: 2, maxResults: 3 });
  const { ref } = hits.messages[0];
  const info = (await call('getMessageDetails', { ref, fields: ['to', 'cc'] })).value;
  assert.deepEqual(info, { headers: { to: 'b', cc: 'c'.repeat(512) }, truncated: ['cc'] });
  const first = (await call('listAttachments', { ref })).value;
  assert.equal(first.nextOffset, 8);
  assert.deepEqual(first.items[1], { name: 'file1', size: 1, contentType: 'text/plain' });
  assert.equal((await call('listAttachments', { ref, offset: 8 })).value.items.length, 2);
  assert.equal(calls.at(-1).args.saveAttachments, false);
  assert.doesNotMatch(JSON.stringify(first), /private fixture/);
  const before = calls.length;
  assert.ok((await call('getMessageDetails', { ref, fields: ['body'] })).failed);
  assert.ok((await call('searchMailBodies', { phrase: '  ' })).failed);
  assert.equal(calls.length, before);
});

test('compose new mail always opens for review', async () => {
  const { call, calls } = setup();
  const args = { to: 'fixture@example.invalid', subject: 'Demo', body: 'Fixture only' };
  assert.deepEqual((await call('draftNewMail', args)).value, { opened: true });
  assert.deepEqual(calls[0], { name: 'sendMail', args: { ...args, isHtml: false, skipReview: false } });
  assert.ok((await call('draftNewMail', { ...args, skipReview: true })).failed);
  assert.equal(calls.length, 1);
});

test('validate entire selection, set unread, and report partially submitted moves', async () => {
  const { call, calls, failures } = setup();
  const refs = (await call('findMail', {})).value.messages.map(row => row.ref);
  const first = (await call('listFolders', {})).value;
  const last = (await call('listFolders', { offset: first.nextOffset })).value;
  const { folder, name } = last.items[0];
  assert.equal(name, 'Folder7 / Folder8');
  assert.doesNotMatch(JSON.stringify(first), /mock:/);
  const before = calls.length;
  assert.ok((await call('moveMessages', { folder, refs: [refs[0], 'expired'] })).failed);
  assert.ok((await call('moveMessages', { folder: 'expired', refs })).failed);
  assert.ok((await call('setReadState', { refs: [refs[0], refs[0]], read: true })).failed);
  assert.equal(calls.length, before);
  const mark = await call('setReadState', { refs, read: false });
  assert.equal(mark.value.outcomes.length, 3);
  assert.deepEqual(calls.at(-1).args, { messageId: 'C', folderPath: 'mock://inbox', read: false });
  failures.add('B');
  const moved = await call('moveMessages', { folder, refs });
  assert.ok(moved.failed);
  assert.deepEqual(moved.value.outcomes.map(row => row.status), ['moveRequested', 'unconfirmed']);
  assert.deepEqual(moved.value.unattempted, [refs[2]]);
  assert.equal(calls.at(-1).args.moveTo, 'mock://folder8');
  assert.ok((await call('listAttachments', { ref: refs[0] })).failed);
  assert.ok((await call('listAttachments', { ref: refs[1] })).failed);
  assert.equal((await call('listAttachments', { ref: refs[2] })).failed, false);
});
