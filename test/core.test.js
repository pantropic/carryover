const test = require('node:test');
const assert = require('node:assert');
for (const f of ['util', 'models', 'handoff', 'export', 'search', 'store']) require(`../core/${f}.js`);
require('../platforms/platforms.js');
const CO = globalThis.CO;

const msg = (role, text, extra = {}) => ({ role, text, attachments: [], ...extra });
const longChat = (n) => Array.from({ length: n }, (_, i) => msg(i % 2 ? 'assistant' : 'user', `message ${i} ` + 'word '.repeat(300)));

test('context windows and meter tiers', () => {
  assert.equal(CO.contextWindow('claude', 'claude-sonnet-5-5'), 500000);
  assert.equal(CO.contextWindow('claude', 'claude-opus-5-5'), 1000000);
  assert.equal(CO.contextWindow('claude', 'claude-sonnet-4-5'), 200000);
  assert.equal(CO.contextWindow('claude', '', 32000), 32000);
  for (const id of Object.keys(CO.PLATFORMS)) assert.ok(CO.contextWindow(id, '') > 0, id);
  const s = CO.meterState({ messages: [msg('user', 'a'.repeat(3800 * 8))] }, 8000);
  assert.equal(s.percent, 100);
  assert.equal(s.tier, 'crit');
  assert.equal(s.messagesLeft, 0);
});

test('move-now limit: percent, token cap and compaction', () => {
  const conv = { messages: [msg('user', 'a'.repeat(3800 * 5))] };
  assert.equal(CO.meterState(conv, 10000).over, false);
  assert.equal(CO.meterState(conv, 12000).tier, 'ok');
  assert.equal(CO.meterState(conv, 10000, '', { redPercent: 50 }).over, true);
  assert.equal(CO.meterState(conv, 10000, '', { redPercent: 60 }).tier, 'warn');
  const capped = CO.meterState(conv, 1000000, '', { redPercent: 70, limitTokens: 4000 });
  assert.equal(capped.limit, 4000);
  assert.equal(capped.over, true);
  const compacted = { messages: [...conv.messages, msg('assistant', 'ok', { compaction: 'short summary' }), msg('user', 'hi')] };
  const s = CO.meterState(compacted, 1000000);
  assert.ok(s.used < 100);
  assert.equal(s.compacted, true);
  assert.equal(s.tier, 'crit');
});

test('Claude parser keeps the compaction marker', () => {
  const c = CO.parsers.claude({ chat_messages: [{ uuid: '1', sender: 'assistant', content: [], compaction_summary: [{ text: 'sum' }] }] });
  assert.equal(c.messages[0].compaction, 'sum');
});

test('recent sends are counted per platform and window', () => {
  const chats = [{ platform: 'chatgpt', messages: [msg('user', 'a', { time: 100 }), msg('user', 'b', { time: 10 }), msg('assistant', 'c', { time: 100 })] }];
  assert.equal(CO.recentSends(chats, [], 'chatgpt', 50), 1);
  assert.equal(CO.recentSends(chats, [60, 70, 5], 'chatgpt', 50), 2);
  assert.equal(CO.recentSends(chats, [], 'grok', 0), 0);
});

test('small chat is carried inline, in full, with the unsent draft', () => {
  const seed = CO.buildSeed({ title: 'Trip', from: 'chatgpt', messages: [msg('user', 'Plan Kyoto'), msg('assistant', 'Sure')], draft: 'and day 2?' });
  assert.equal(seed.file, null);
  assert.match(seed.text, /Plan Kyoto/);
  assert.match(seed.text, /=== MY NEXT MESSAGE ===\nand day 2\?/);
  assert.ok(seed.text.startsWith(CO.SEED_TAG));
});

const tagged = (n) => Array.from({ length: n }, (_, i) => msg(i % 2 ? 'assistant' : 'user', `<${i}> ` + 'word '.repeat(300)));
const has = (text, i) => text.includes(`<${i}> `);
const everything = (seed) => seed.text + (seed.file?.content || '');

test('each mode keeps its share of the chat word for word', () => {
  const messages = tagged(40);
  for (const [mode, kept] of [['complete', 40], ['mostly', 30], ['half', 20], ['lean', 10]]) {
    const seed = CO.buildSeed({ title: 't', from: 'claude', mode, messages, brief: 'NOTES', targetWindow: 200000 });
    assert.equal(seed.carried.length, kept, mode);
    assert.ok(has(everything(seed), 39), mode);
    assert.ok(has(everything(seed), 40 - kept), mode);
    assert.ok(has(everything(seed), 0), `${mode} keeps the opening request`);
    if (kept < 40) assert.ok(!has(everything(seed), 40 - kept - 1) || 40 - kept - 1 === 0, `${mode} summarises the older part`);
    assert.match(seed.text, /NOTES/);
  }
});

test('cost estimates fall from complete to lean, and the last exchange is never split off', () => {
  const sizes = CO.MODES.map((m) => CO.estimateSeed(tagged(40), m.id));
  assert.deepEqual(sizes, [...sizes].sort((a, b) => b - a));
  const lopsided = [msg('user', 'word '.repeat(4000)), msg('user', 'q'), msg('assistant', 'a')];
  assert.equal(CO.split(lopsided, 0.25).recent.length, 2);
});

test('without notes the summary comes from compaction and my own messages', () => {
  const messages = tagged(40);
  messages[3].compaction = 'SITE SUMMARY';
  const seed = CO.buildSeed({ title: 't', from: 'claude', mode: 'lean', messages, priorSummary: 'EARLIER HOP', targetWindow: 200000 });
  assert.match(seed.text, /SITE SUMMARY/);
  assert.match(seed.text, /EARLIER HOP/);
  assert.match(seed.text, /- Me: <20>/);
  assert.ok(!seed.text.includes('- Me: <2>'), 'compacted turns are not outlined again');
  assert.match(seed.summary, /SITE SUMMARY/);
});

test('latest work product from the summarised part travels in full', () => {
  const messages = tagged(40);
  messages[1].work = [{ name: 'app.py', body: 'OLD VERSION' }];
  messages[5].work = [{ name: 'app.py', body: 'NEW VERSION' }];
  const seed = CO.buildSeed({ title: 't', from: 'claude', mode: 'lean', messages, brief: 'n', targetWindow: 200000 });
  assert.match(seed.text, /NEW VERSION/);
  assert.ok(!seed.text.includes('OLD VERSION'));
});

test('lean is capped, so a long chat does not carry a quarter of itself', () => {
  const messages = tagged(400);
  const seed = CO.buildSeed({ title: 't', from: 'claude', mode: 'lean', messages, brief: 'n', targetWindow: 1000000, leanTokens: 8000 });
  const sent = CO.estimateTokens(seed.text + (seed.file?.content || ''));
  assert.ok(sent < 11000, `sent ${sent}`);
  assert.ok(CO.estimateSeed(messages, 'lean', 8000) < 15000);
  const half = CO.buildSeed({ title: 't', from: 'claude', mode: 'half', messages, brief: 'n', targetWindow: 1000000 });
  assert.equal(half.carried.length, 200, 'the cap applies to lean only');
});

test('slimming removes replaced versions and long pastes but keeps what is current', () => {
  const block = (tag) => '```\n' + Array.from({ length: 300 }, (_, i) => `${tag} line ${i} of the file contents`).join('\n') + '\n```';
  const paste = Array.from({ length: 300 }, (_, i) => `log entry ${i} something happened here`).join('\n');
  const messages = [
    msg('user', paste),
    msg('assistant', block('OLD'), { work: [{ name: 'a.py', body: block('OLD').slice(4, -4) }] }),
    msg('assistant', block('NEW'), { work: [{ name: 'a.py', body: block('NEW').slice(4, -4) }] }),
    msg('user', 'q'),
    msg('assistant', 'a'),
  ];
  const slim = CO.slim(messages);
  assert.equal(slim.length, messages.length);
  assert.match(slim[0].text, /middle cut/);
  assert.match(slim[1].text, /older version of a\.py removed/);
  assert.equal(slim[2].text, messages[2].text);
  assert.equal(messages[0].text, paste, 'the originals are untouched');
});

test('saved notes line up by content and everything newer travels', () => {
  const messages = tagged(40);
  const saved = { brief: 'SAVED NOTES', mark: CO.markOf(messages[33]) };
  assert.equal(CO.checkpointIndex(messages, saved), 34);
  assert.equal(CO.checkpointIndex(messages.slice(10), saved), 24);
  assert.equal(CO.checkpointIndex(tagged(5), saved), -1);
  const seed = CO.buildSeed({ title: 't', from: 'claude', mode: 'lean', messages: tagged(40), brief: 'SAVED NOTES', since: 20, targetWindow: 200000, leanTokens: 20000 });
  assert.equal(seed.carried.length, 20, 'all 20 newer messages fit under the cap');
  const tight = CO.buildSeed({ title: 't', from: 'claude', mode: 'lean', messages: tagged(40), brief: 'SAVED NOTES', since: 10, targetWindow: 200000, leanTokens: 2000 });
  assert.ok(tight.carried.length < 30);
  assert.match(tight.text, /SINCE THOSE NOTES/);
  assert.match(tight.text, /SAVED NOTES/);
});

test('notes are suggested under context or usage pressure, and not again right away', () => {
  const state = { percent: 20, over: false };
  assert.equal(CO.notesDue({ state }), false);
  assert.equal(CO.notesDue({ state: { percent: 55 } }), true);
  assert.equal(CO.notesDue({ state, usagePercent: 85 }), true);
  assert.equal(CO.notesDue({ state, usagePercent: 85, newMessages: 2 }), false);
  assert.equal(CO.notesDue({ state, usagePercent: 85, newMessages: 9 }), true);
  assert.equal(CO.notesDue({ state: null, usagePercent: 99 }), false);
  assert.match(CO.briefPrompt({ checkpoint: true }), /saved checkpoint[\s\S]*Decisions and their reasons/);
});

test('compacted mode sends the site summary and what came after it', () => {
  const messages = tagged(40);
  messages[30] = { ...messages[30], compaction: 'SITE COMPACTION SUMMARY' };
  assert.equal(CO.compactionAt(messages), 30);
  const seed = CO.buildSeed({ title: 't', from: 'claude', mode: 'compacted', messages, targetWindow: 200000 });
  assert.equal(seed.carried.length, 10);
  assert.match(seed.text, /SUMMARY THE PREVIOUS AI MADE[\s\S]*SITE COMPACTION SUMMARY/);
  const noted = CO.buildSeed({ title: 't', from: 'claude', mode: 'compacted', messages, brief: 'HOW WE WORK', targetWindow: 200000 });
  assert.match(noted.text, /HOW WE WORK[\s\S]*SITE COMPACTION SUMMARY/);
  assert.ok(CO.estimateSeed(messages, 'compacted') < CO.estimateSeed(messages, 'complete'));
  assert.equal(CO.estimateSeed(tagged(10), 'compacted'), null);
  const none = CO.buildSeed({ title: 't', from: 'claude', mode: 'compacted', messages: tagged(10), targetWindow: 200000 });
  assert.doesNotMatch(none.text, /WHEN IT COMPACTED/);
  assert.equal(CO.mode('nonsense').id, 'lean');
});

test('every AI has a link, a window and a usage estimate that settings can override', () => {
  for (const [id, p] of Object.entries(CO.PLATFORMS)) {
    assert.ok(p.newChat && p.color && p.url('x').includes('x'), id);
    assert.ok(CO.contextWindow(id, '') >= 128000, id);
    assert.ok(CO.ESTIMATES[id].session > 0 && CO.ESTIMATES[id].week > 0, id);
  }
  assert.deepEqual(CO.planFor('kimi', {}), CO.ESTIMATES.kimi);
  assert.equal(CO.planFor('grok', { limits: { grok: { session: 7, hours: 0 } } }).session, 7);
  assert.equal(CO.planFor('grok', { limits: { grok: { session: 7, hours: 0 } } }).hours, 5);
});

test('the notes request pushes for completeness in every variant', () => {
  for (const opts of [{ share: 0.25 }, { share: 1 }, { share: 0 }, { checkpoint: true }]) {
    const prompt = CO.briefPrompt(opts);
    assert.match(prompt, /very first message/);
    assert.match(prompt, /second time/);
    assert.match(prompt, /never invent/);
    assert.match(prompt, /not as a canvas, artifact or file/);
    assert.doesNotMatch(prompt, /under about \d+ words/);
  }
});

test('compaction summary is found as a field or as a content block', () => {
  const chat = (extra) => ({ name: 'SECRET TITLE', chat_messages: [{ uuid: 'a', sender: 'assistant', content: [{ type: 'text', text: 'SECRET TEXT' }], ...extra }] });
  const read = (extra) => CO.parsers.claude(chat(extra)).messages[0].compaction;
  assert.equal(read({ compaction_summary: [{ type: 'text', text: 'S1' }] }), 'S1');
  assert.equal(read({ compaction_summary: 'S2' }), 'S2');
  assert.equal(read({ content: [{ type: 'compaction', content: [{ type: 'text', text: 'S3' }] }] }), 'S3');
  assert.equal(read({}), undefined);
});

test('sizes are measured from the handoff itself and follow the chat', () => {
  const size = (messages, more) => CO.estimateSeed(messages, 'complete', 8000, more);
  const seed = CO.buildSeed({ title: '', from: '', mode: 'complete', messages: tagged(40) });
  assert.equal(size(tagged(40)), CO.estimateTokens(seed.text) + CO.estimateTokens(seed.file?.content));
  assert.ok(size(tagged(60)) > size(tagged(40)));
  assert.equal(size(tagged(40), { pendingNotes: 4000 }), size(tagged(40)) + 4000);
});

test('the chat turns orange at 50% and red at 65% by default', () => {
  const at = (tokens) => CO.meterState({ messages: [msg('user', 'x'.repeat(Math.round(tokens * 3.8)))] }, 10000);
  assert.equal(at(4900).tier, 'ok');
  assert.equal(at(5100).tier, 'warn');
  assert.equal(at(6400).over, false);
  assert.equal(at(6600).tier, 'crit');
  assert.equal(at(100).warnAt, 5000);
  assert.equal(at(100).limit, 6500);
});

test('the free plan shrinks the window and the usage estimate', () => {
  for (const id of Object.keys(CO.PLATFORMS)) {
    assert.ok(CO.contextWindow(id, '', 0, 'free') <= CO.contextWindow(id, '', 0, 'paid'), id);
    assert.ok(CO.planFor(id, { plans: { [id]: 'free' } }).session <= CO.planFor(id, {}).session, id);
  }
  assert.equal(CO.contextWindow('chatgpt', '', 0, 'free'), 27000);
  assert.equal(CO.contextWindow('chatgpt', '', 64000, 'free'), 64000, 'a chosen window wins');
});

test('the ChatGPT plan is read from the account check', () => {
  const answer = (plan_type) => ({ accounts: { default: { account: { plan_type } } } });
  assert.equal(CO.chatgptPlan(answer('free')), 'free');
  assert.equal(CO.chatgptPlan(answer('plus')), 'paid');
  assert.equal(CO.chatgptPlan({ accounts: { 'only-one': { account: { plan_type: 'free' } } } }), 'free');
  assert.equal(CO.chatgptPlan({}), null);
  assert.equal(CO.chatgptPlan({ accounts: { a: {}, b: {} } }), null);
});

test('notes are read from the site data only when they answer the new request', () => {
  const ask = msg('user', '[CarryOver brief request]\nplease');
  const old = [ask, msg('assistant', '<carryover_brief>OLD</carryover_brief>')];
  assert.equal(CO.briefRequests(old), 1);
  assert.equal(CO.newBrief(old, 1), '', 'an earlier request does not count');
  assert.equal(CO.newBrief([...old, ask], 1), '', 'no reply yet');
  assert.equal(CO.newBrief([...old, ask, msg('assistant', '<carryover_brief>half wri')], 1), '', 'still writing');
  assert.equal(CO.newBrief([...old, ask, msg('assistant', '<carryover_brief>NEW</carryover_brief>')], 1), 'NEW');
});

test('brief request asks for understanding, and covers the older part only when summarising', () => {
  assert.match(CO.briefPrompt({ share: 1 }), /do NOT recap/);
  assert.match(CO.briefPrompt({ share: 1 }), /UNDERSTANDING/);
  assert.match(CO.briefPrompt({ share: 0.25, startsAt: 'hello there' }), /starts "hello there"/);
});

test('large chat attaches the complete history and quotes the latest messages', () => {
  const messages = longChat(40);
  const seed = CO.buildSeed({ title: 'Big: one', from: 'claude', messages, brief: 'THE BRIEF', targetWindow: 200000 });
  assert.equal(seed.file.name, 'carryover-history - Big one.md');
  assert.equal(seed.omitted, 0);
  const sent = seed.text + seed.file.content;
  for (let i = 0; i < 40; i++) assert.equal(sent.split(`message ${i} `).length - 1, 1, `message ${i}`);
  assert.match(seed.text, /THE BRIEF/);
  assert.match(seed.text, /message 39 /);
  assert.ok(seed.text.length < seed.file.content.length);
});

test('history too big for the target keeps the opening and the newest messages', () => {
  const seed = CO.buildSeed({ title: 't', from: 'gemini', messages: longChat(200), targetWindow: 32000 });
  assert.ok(seed.omitted > 0);
  assert.match(seed.file.content, /message 0 /);
  assert.match(seed.file.content + seed.text, /message 199 /);
  assert.ok(CO.estimateTokens(seed.file.content) < 32000 * 0.5);
});

test('attachment text travels; unreadable files are named', () => {
  const m = msg('user', 'see file', { attachments: [{ name: 'a.csv', text: 'x,y' }, { name: 'p.png' }] });
  const { text } = CO.transcript([m]);
  assert.match(text, /x,y/);
  assert.match(text, /p\.png - contents could not be read/);
});

test('a second handoff keeps the original history without nesting seeds', () => {
  const inherited = [msg('user', 'original goal'), msg('assistant', 'original answer')];
  const now = [
    msg('user', `${CO.SEED_TAG}\nstuff\n=== MY NEXT MESSAGE ===\nnext question`),
    msg('assistant', 'next answer'),
    msg('user', CO.briefPrompt()),
    msg('assistant', 'the brief'),
  ];
  assert.deepEqual(CO.cleanMessages(now, inherited).map((m) => m.text), ['original goal', 'original answer', 'next question', 'next answer']);
  const quiet = [msg('user', `${CO.SEED_TAG}\nstuff`), msg('assistant', 'Ready'), msg('user', 'go')];
  assert.deepEqual(CO.cleanMessages(quiet, inherited).map((m) => m.text), ['original goal', 'original answer', 'go']);
  assert.equal(CO.cleanMessages(quiet).length, 3);
});

test('brief extraction', () => {
  assert.equal(CO.extractBrief('x <carryover_brief>\nhello\n</carryover_brief> y'), 'hello');
  assert.equal(CO.extractBrief('You have reached your limit.'), '');
});

test('ChatGPT parser follows the active branch and skips tool noise', () => {
  const node = (id, parent, role, text, extra = {}) => [id, { id, parent, message: { author: { role }, content: { content_type: 'text', parts: [text] }, metadata: {}, ...extra } }];
  const c = CO.parsers.chatgpt({
    title: 'T',
    current_node: 'd',
    mapping: Object.fromEntries([
      node('a', null, 'user', 'hi'),
      node('old', 'a', 'assistant', 'abandoned branch'),
      node('b', 'a', 'assistant', 'search call', { recipient: 'web.run' }),
      node('c', 'b', 'tool', 'tool output'),
      node('d', 'c', 'assistant', 'answer'),
    ]),
  });
  assert.deepEqual(c.messages.map((m) => m.text), ['hi', 'answer']);
});

test('Claude parser applies artifact updates and keeps attachment text', () => {
  const c = CO.parsers.claude({
    name: 'N',
    chat_messages: [
      { uuid: '1', sender: 'human', content: [{ type: 'text', text: 'make it' }], attachments: [{ file_name: 'n.txt', extracted_content: 'notes' }] },
      { uuid: '2', sender: 'assistant', content: [{ type: 'tool_use', name: 'artifacts', input: { id: 'x', command: 'create', content: 'v1 code' } }] },
      { uuid: '3', sender: 'assistant', content: [{ type: 'tool_use', name: 'artifacts', input: { id: 'x', command: 'update', old_str: 'v1', new_str: 'v2' } }] },
    ],
  });
  assert.equal(c.messages[0].attachments[0].text, 'notes');
  assert.match(c.messages[2].text, /v2 code/);
});

test('search: phrases, exclusions, filters', () => {
  const chats = [
    { platform: 'claude', id: '1', title: 'Recipes', updated: 2, messages: [msg('user', 'chocolate cake please')] },
    { platform: 'grok', id: '2', title: 'Code', updated: 1, messages: [msg('assistant', 'cake_shop = true')] },
  ];
  assert.equal(CO.search(chats, 'cake').length, 2);
  assert.equal(CO.search(chats, '"chocolate cake"').length, 1);
  assert.equal(CO.search(chats, 'cake -chocolate')[0].chat.id, '2');
  assert.equal(CO.search(chats, 'cake', { role: 'assistant' }).length, 1);
  assert.equal(CO.search(chats, 'cake', { platform: 'claude' }).length, 1);
});

test('export escapes HTML', () => {
  const out = CO.exportChats([{ title: '<x>', messages: [msg('user', '<img src=x onerror=alert(1)>')] }], 'html');
  assert.ok(!out.body.includes('<img'));
});

test('store: deleting a folder removes subfolders and filing; restore validates', async () => {
  await CO.store.set('folders', [{ id: 'a' }, { id: 'b', parent: 'a' }, { id: 'c' }]);
  await CO.store.set('filed', { k1: 'b', k2: 'c' });
  await CO.store.deleteFolder('a');
  const lib = await CO.store.library();
  assert.deepEqual(lib.folders.map((f) => f.id), ['c']);
  assert.deepEqual(lib.filed, { k2: 'c' });
  await assert.rejects(CO.store.restore({ app: 'other' }));
});
