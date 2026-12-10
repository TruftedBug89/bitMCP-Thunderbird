import test from 'node:test';
import assert from 'node:assert/strict';
import { server } from '../src/protocol.js';

function fixture() {
  const calls = [];
  const body = 'a'.repeat(1500) + 'invoice [42]' + 'b'.repeat(500) + 'Invoice [42]';
  const handle = server(async request => {
    calls.push(request);
    if (request.method === 'tools/list') {
      return { result: { tools: ['searchMessages', 'getMessage', 'replyToMessage', 'sendMail'].map(name => ({ name })) } };
    }
    const { name, arguments: args } = request.params;
    let data;
    if (name === 'searchMessages') {
      data = args.countOnly ? { count: 25 } : { hasMore: true, messages: Array.from({ length: args.maxResults },
        (_, index) => ({ id: 'fixture-' + (args.offset + index), folderPath: 'mock://mail',
          author: 'Fixture Sender', subject: 's'.repeat(500), recipients: 'hidden-fixture' })) };
    } else if (name === 'getMessage') data = { body, attachments: ['hidden-fixture'] };
    else if (name === 'replyToMessage') data = { success: true };
    else assert.fail('Unexpected upstream tool');
    return { result: { content: [{ type: 'text', text: JSON.stringify(data) }] } };
  });
  const request = (method, params) => handle(JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }));
  const call = (name, args) => request('tools/call', { name, arguments: args });
  return { calls, request, call };
}
const value = response => JSON.parse(response.result.content[0].text);

test('catalog, counts and search results have bounded output', async () => {
  const { request, call, calls } = fixture();
  const catalog = (await request('tools/list')).result.tools;
  assert.deepEqual(catalog.map(t => t.name), ['findMail', 'countMail', 'readReplyContext', 'findInMessage', 'draftReply',
    'draftNewMail', 'getMessageDetails', 'searchMailBodies', 'listAttachments']);
  assert.ok(JSON.stringify(catalog).length < 6000);
  assert.deepEqual(value(await call('countMail', { unreadOnly: true })), { count: 25 });
  assert.equal(calls.at(-1).params.arguments.countOnly, true);
  const page = value(await call('findMail'));
  assert.equal(page.messages.length, 3);
  assert.equal(page.nextOffset, 3);
  assert.equal(page.messages[0].subject.length, 144);
  assert.doesNotMatch(JSON.stringify(page), /mock:|hidden-fixture|fixture-0/);
  const next = value(await call('findMail', { offset: page.nextOffset, limit: 8 }));
  assert.equal(next.nextOffset, 11);
  assert.equal(calls.at(-1).params.arguments.offset, 3);
});

test('read and locate provide usable continuation offsets', async () => {
  const { call } = fixture();
  const { ref } = value(await call('findMail')).messages[0];
  const first = value(await call('readReplyContext', { ref }));
  assert.equal(first.excerpt.length, 1200);
  const rest = value(await call('readReplyContext', { ref, offset: first.nextOffset, length: 3200 }));
  assert.equal(rest.excerpt.indexOf('invoice'), 300);
  assert.ok(!Object.hasOwn(rest, 'nextOffset'));
  const search = offset => call('findInMessage', { ref, phrase: 'INVOICE [42]', offset });
  const hit = value(await search(0));
  assert.equal(hit.matchOffset, 1500);
  assert.ok(hit.excerpt.length < 450);
  assert.equal(value(await search(hit.nextOffset)).matchOffset, 2012);
  assert.deepEqual(value(await search(2024)), { found: false });
});

test('draft always opens for review and only accepts a known reference', async () => {
  const { call, calls } = fixture();
  const { ref } = value(await call('findMail')).messages[0];
  assert.deepEqual(value(await call('draftReply', { ref, body: 'Synthetic reply', replyAll: true })), { opened: true });
  assert.deepEqual(calls.at(-1).params, { name: 'replyToMessage', arguments: {
    messageId: 'fixture-0', folderPath: 'mock://mail', body: 'Synthetic reply', replyAll: true, skipReview: false,
  } });
  const before = calls.length;
  for (const [name, args] of [
    ['draftReply', { ref, body: 'x', skipReview: true }], ['sendMail', {}], ['deleteMessages', {}],
    ['findMail', { limit: 9 }], ['findInMessage', { ref, phrase: '' }], ['readReplyContext', { ref: 'stale' }],
  ]) assert.equal((await call(name, args)).result.isError, true);
  assert.equal(calls.length, before);
});

test('references expire at capacity and between sessions', async () => {
  const { call } = fixture();
  const original = value(await call('findMail', { limit: 1 })).messages[0].ref;
  assert.equal(value(await call('findMail', { limit: 1 })).messages[0].ref, original);
  for (let offset = 1; offset <= 128; offset += 8) await call('findMail', { limit: 8, offset });
  assert.equal((await call('readReplyContext', { ref: original })).result.isError, true);
  assert.equal((await fixture().call('readReplyContext', { ref: original })).result.isError, true);
});

test('catalog follows extension permissions and errors omit upstream payloads', async () => {
  const handle = server(async req => req.method === 'tools/list'
    ? { result: { tools: [{ name: 'searchMessages' }] } }
    : { error: { message: 'synthetic private detail' } });
  const send = (method, params) => handle(JSON.stringify({ jsonrpc: '2.0', id: 2, method, params }));
  const listed = await send('tools/list');
  assert.deepEqual(listed.result.tools.map(t => t.name), ['findMail', 'countMail', 'searchMailBodies']);
  assert.doesNotMatch(JSON.stringify(await send('tools/call', { name: 'countMail' })), /private detail/);
  assert.equal((await handle('{')).error.code, -32700);
  assert.equal(await handle('{"jsonrpc":"2.0","method":"notifications/initialized"}'), null);
});
