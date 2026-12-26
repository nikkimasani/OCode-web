import test from 'node:test';
import assert from 'node:assert/strict';
import { guardChat, cleanMessages, isAllowed, MAX_MESSAGES } from '../lib/chat-guard.ts';

const env = { ALLOWED_EMAILS: 'me@x.test, You@x.test', OPENAI_API_KEY: 'k' };
const hello = [{ role: 'user', parts: [{ type: 'text', text: 'hi' }] }];
let uses;
const caller = (email, usage = { allowed: true }) => async () => ({ email, takeUse: async () => { uses++; return usage; } });
const request = (body = { messages: hello }, token = 't') => new Request('http://x/api/chat', { method: 'POST', headers: token ? { authorization: `Bearer ${token}` } : {}, body: typeof body === 'string' ? body : JSON.stringify(body) });
test.beforeEach(() => { uses = 0; });

test('allowed account passes and is counted once', async () => {
  const result = await guardChat(request(), env, caller('YOU@x.test'));
  assert.equal(result.messages.length, 1);
  assert.equal(uses, 1);
});
test('refusals, none of them counted', async () => {
  const cases = [
    [request(undefined, ''), env, caller('me@x.test'), 401],
    [request(), env, async () => null, 401],
    [request(), env, caller('other@x.test'), 403],
    [request(), env, caller(null), 403],
    [request(), { ...env, ALLOWED_EMAILS: undefined }, caller('me@x.test'), 403],
    [request(), { ...env, OPENAI_API_KEY: '' }, caller('me@x.test'), 503],
    [request('not json'), env, caller('me@x.test'), 400],
    [request({ messages: [] }), env, caller('me@x.test'), 400],
    [request('x'.repeat(400_001)), env, caller('me@x.test'), 413],
  ];
  for (const [req, e, who, status] of cases) assert.equal((await guardChat(req, e, who)).status, status);
  assert.equal(uses, 0);
});
test('daily limits, and a limit that cannot be checked', async () => {
  for (const [usage, status] of [[{ allowed: false, reason: 'person', limit: 60 }, 429], [{ allowed: false, reason: 'everyone' }, 429], [{ allowed: false, reason: 'unknown_app' }, 503], [null, 503]])
    assert.equal((await guardChat(request(), env, async () => ({ email: 'me@x.test', takeUse: async () => usage }))).status, status);
});
test('system prompts, files and oversized chats are not passed on', () => {
  assert.equal(typeof cleanMessages([{ role: 'system', parts: [{ type: 'text', text: 'x' }] }, ...hello]), 'string');
  assert.deepEqual(cleanMessages([{ role: 'user', parts: [{ type: 'file', url: 'http://x' }, { type: 'text', text: 'hi' }] }])[0].parts, [{ type: 'text', text: 'hi' }]);
  assert.equal(typeof cleanMessages(Array(MAX_MESSAGES + 1).fill(hello[0])), 'string');
  assert.equal(typeof cleanMessages([{ role: 'user', parts: [{ type: 'text', text: 'x'.repeat(60_001) }] }]), 'string');
  assert.equal(typeof cleanMessages([null]), 'string');
});
test('an empty allow list allows nobody', () => {
  assert.equal(isAllowed('a@x.test', ' , '), false);
  assert.equal(isAllowed('', ''), false);
});
