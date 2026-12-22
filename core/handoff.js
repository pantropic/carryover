(function (CO) {
  CO.SEED_TAG = '[CarryOver handoff]';
  const BRIEF_TAG = '[CarryOver brief request]';
  const OPEN = '<carryover_brief>';
  const CLOSE = '</carryover_brief>';

  CO.MODES = [
    { id: 'complete', name: 'Complete chat', share: 1, detail: 'All of it word for word. Most exact, uses the most context.' },
    { id: 'mostly', name: 'Mostly complete', share: 0.75, detail: 'Latest 75% word for word, the oldest 25% summarised.' },
    { id: 'half', name: 'Half and half', share: 0.5, detail: 'Older half summarised, newer half word for word.' },
    { id: 'lean', name: 'Lean', share: 0.25, detail: '75% summarised, latest 25% word for word, with a size cap. Uses the least context.' },
    { id: 'compacted', name: 'Compacted notes', share: 0, detail: 'The summary the AI itself made when it compacted this chat, then everything since word for word.' },
  ];
  CO.mode = (id) => CO.MODES.find((m) => m.id === id) || CO.MODES.find((m) => m.id === 'lean');
  CO.compactionAt = (messages) => messages.findLastIndex((m) => m.compaction);
  const sinceCompaction = (messages) => Math.max(0, Math.min(CO.compactionAt(messages), messages.length - 2));

  const BIG = 1500;
  const FENCE = /```[^\n]*\n[\s\S]*?```/g;
  const isBig = (text) => CO.estimateTokens(text) > BIG;
  const shorten = (text) => {
    const lines = text.split('\n');
    const [head, tail] =
      lines.length > 40
        ? [lines.slice(0, 15).join('\n'), lines.slice(-10).join('\n')]
        : [text.slice(0, 1500), text.slice(-1000)];
    return `${head}\n[... middle cut to save space ...]\n${tail}`;
  };

  CO.slim = (messages) => {
    const newest = new Map();
    messages.forEach((m, at) => (m.work || []).forEach((w) => newest.set(w.name, { body: w.body, at })));
    const current = [...newest.values()].map((v) => v.body);
    const lastBig = messages.findLastIndex((m) => (m.text.match(FENCE) || []).some(isBig));

    return messages.map((m, i) => {
      if (i >= messages.length - 2) return m;
      let text = m.text;
      for (const w of m.work || [])
        if (newest.get(w.name).at > i) text = text.replace(w.body, () => `[older version of ${w.name} removed, a newer one comes later]`);
      const fences = text.match(FENCE) || [];
      const keep = i === lastBig ? fences.findLast(isBig) : null;
      text = text.replace(FENCE, (f) => (!isBig(f) || f === keep || current.some((body) => f.includes(body)) ? f : shorten(f)));
      if (m.role === 'user' && !fences.length && isBig(text)) text = shorten(text);
      const attachments = (m.attachments || []).map((a) => (a.text && isBig(a.text) ? { ...a, text: shorten(a.text) } : a));
      return { ...m, text, attachments };
    });
  };

  CO.split = (messages, share, maxTokens = Infinity) => {
    if (share >= 1) return { older: [], recent: messages };
    const sizes = messages.map((m) => CO.messageTokens(m));
    const target = Math.min(sizes.reduce((a, b) => a + b, 0) * share, maxTokens);
    let from = messages.length;
    let kept = 0;
    while (from > 0 && (messages.length - from < 2 || kept + sizes[from - 1] / 2 <= target)) kept += sizes[--from];
    return { older: messages.slice(0, from), recent: messages.slice(from) };
  };

  const METHOD = `Before you write, go back to the very first message and work through the whole conversation in order. Do not rely on your impression of the latest turns: early messages usually set the rules.
Be exhaustive and concrete. Length is not a concern; losing a detail is. Write the actual value, wording, name or line, never a reference to it ("the error above", "the settings we discussed", "as before").`;

  const UNDERSTANDING = `PART A - UNDERSTANDING. Help the next assistant understand what is going on, as a colleague would explain it, with an example from this chat wherever it helps.
- What this is really about: my underlying aim, why it matters to me, what a good result looks like.
- Who I am: background, skill level, how I write, what language, tone, length and format I want back.
- How we have been working: who decides what, how much initiative you take, pace, when you check with me.
- Every instruction, rule and preference I gave that still applies, quoting my own words.
- Corrections and friction: each thing I pushed back on or had to repeat, what annoyed me, mistakes of yours not to repeat.
- What I care about that I never said outright (mark these as your inference).
- Shorthand and names we use, and what they refer to.
- Right now: what was just happening, the mood of it, what I was about to do, and how you should answer next.`;

  const RECORD = `- Goal, success criteria, constraints and deadlines.
- What was done, step by step and in order, with the outcome of each step.
- Decisions and their reasons; options rejected; things that failed, how they failed and why.
- Exact details: every name, number, date, version, price, path, link, command, setting, error message and definition that came up.
- What is confirmed or tested, what is only assumed, and what turned out to be wrong.
- Every file, document, piece of code or other work product: what it is, its current state, and its current text in full if it is not otherwise passed on.
- Information I supplied (pasted text, files, data): what it contained that matters.
- Anything promised, postponed or mentioned as "later".
- Open questions, and the very next step in enough detail to start it immediately.`;

  const CHECK = `Before you finish, go through the conversation a second time looking only for what your notes still lack, and add it. The test: someone who has never seen this chat could continue it without asking me a single question.
If you can no longer see parts of the conversation (shortened or compacted), say which, pass on everything you do still know about them, and never invent. If you are running out of room, tighten wording, not facts.`;

  CO.briefPrompt = ({ share = 0.25, startsAt = '', checkpoint = false } = {}) => {
    const rest = checkpoint
      ? `PART B - RECORD. This is a saved checkpoint: a later assistant may rely on it instead of reading anything before this point, so cover the whole conversation so far:
${RECORD}`
      : share >= 1
        ? 'The next assistant also gets the whole transcript, so do NOT recap it. Write Part A thoroughly, then list the open questions, anything promised or postponed, and the next step.'
        : `PART B - RECORD. The next assistant gets word for word only the later part of this chat${startsAt ? `, beginning with the message that starts "${startsAt}"` : ''}. Everything before that reaches it ONLY through what you write, so cover it completely:
${RECORD}`;
    return `${BRIEF_TAG}
I'm moving this conversation to a new chat, possibly with a different AI that knows nothing about it. I should not have to explain anything again, and it should not feel like starting over. What you write now is what it will know.

${METHOD}

${UNDERSTANDING}

${rest}

${CHECK}

Skip anything generic. Reply in the chat itself, not as a canvas, artifact or file. Put everything between ${OPEN} and ${CLOSE} and write nothing else.`;
  };
  CO.briefRequests = (messages) => messages.filter((m) => m.role === 'user' && m.text.trimStart().startsWith(BRIEF_TAG)).length;
  CO.newBrief = (messages, before) => {
    if (CO.briefRequests(messages) <= before) return '';
    const asked = messages.findLastIndex((m) => m.role === 'user' && m.text.trimStart().startsWith(BRIEF_TAG));
    const reply = messages.slice(asked + 1).findLast((m) => m.role === 'assistant');
    return reply?.text.includes(CLOSE) ? CO.extractBrief(reply.text) : '';
  };
  CO.briefDone = (text) => text.includes(CLOSE);

  CO.extractBrief = (reply) => {
    if (!reply) return '';
    const start = reply.indexOf(OPEN);
    if (start >= 0) {
      const rest = reply.slice(start + OPEN.length);
      const end = rest.indexOf(CLOSE);
      return (end >= 0 ? rest.slice(0, end) : rest).trim();
    }
    return reply.trim().length > 400 ? reply.trim() : '';
  };

  CO.cleanMessages = (messages, inherited = []) => {
    const own = [];
    let skipReply = false;
    for (const m of messages || []) {
      const text = (m.text || '').trimStart();
      if (m.role === 'user' && text.startsWith(BRIEF_TAG)) {
        skipReply = true;
        continue;
      }
      if (skipReply && m.role === 'assistant') continue;
      skipReply = false;
      if (m.role === 'user' && text.startsWith(CO.SEED_TAG)) {
        if (inherited.length) {
          const asked = text.split('\n=== MY NEXT MESSAGE ===\n')[1];
          if (asked) own.push({ ...m, text: asked.trim(), attachments: [] });
          else skipReply = true;
          continue;
        }
      }
      own.push(m);
    }
    return [...inherited, ...own];
  };

  CO.markOf = (m) => `${m.role}:${(m.text || '').replace(/\s+/g, ' ').trim().slice(0, 120)}`;
  CO.checkpointIndex = (messages, saved) => {
    if (!saved?.brief) return -1;
    const at = messages.findLastIndex((m) => CO.markOf(m) === saved.mark);
    return at < 0 ? -1 : at + 1;
  };

  CO.notesDue = ({ state, usagePercent = null, newMessages = null, contextAt = 50, usageAt = 80 }) =>
    !!state &&
    (state.over || state.percent >= contextAt || (usagePercent != null && usagePercent >= usageAt)) &&
    (newMessages == null || newMessages >= 8);

  const speaker = (m) => (m.role === 'user' ? 'USER' : 'ASSISTANT');

  const block = (m) => {
    const parts = [`### ${speaker(m)}`, (m.text || '').trim()];
    for (const a of m.attachments || []) {
      parts.push(
        a.text
          ? `--- attached: ${a.name} ---\n${a.text}\n--- end of ${a.name} ---`
          : `(attached: ${a.name} - contents could not be read, ask me to re-upload it if you need it)`
      );
    }
    return parts.filter(Boolean).join('\n\n');
  };

  CO.transcript = (messages, maxTokens = Infinity) => {
    const blocks = messages.filter((m) => m.text || m.attachments?.length).map(block);
    const sizes = blocks.map((b) => CO.estimateTokens(b));
    if (sizes.reduce((a, b) => a + b, 0) <= maxTokens) return { text: blocks.join('\n\n'), omitted: 0 };

    const keepFirst = Math.min(sizes[0], maxTokens * 0.2);
    let budget = maxTokens - keepFirst;
    let from = blocks.length;
    while (from > 1 && sizes[from - 1] <= budget) budget -= sizes[--from];
    const first = sizes[0] > keepFirst ? `${blocks[0].slice(0, Math.floor(keepFirst * 3.5))}\n[...cut]` : blocks[0];
    const tail = blocks.slice(Math.max(from, 1));
    if (!tail.length && blocks.length > 1) {
      tail.push(`[...cut]\n${blocks.at(-1).slice(-Math.floor(budget * 3.5))}`);
      from = blocks.length - 1;
    }
    const omitted = Math.max(from, 1) - 1;
    const note = omitted ? [`[${omitted} earlier messages left out to fit this model]`] : [];
    return { text: [first, ...note, ...tail].join('\n\n'), omitted };
  };

  const INLINE_LIMIT = 6000;

  const clip = (text, chars) => {
    const flat = String(text || '').replace(/\s+/g, ' ').trim();
    return flat.length > chars ? `${flat.slice(0, chars)}…` : flat;
  };

  CO.digest = (messages, maxTokens = 6000) => {
    const lines = messages
      .filter((m) => m.text)
      .map((m) => (m.role === 'user' ? `- Me: ${clip(m.text, 400)}` : `  Assistant: ${clip(m.text, 200)}`));
    let used = 0;
    let from = lines.length;
    while (from > 0 && used + CO.estimateTokens(lines[from - 1]) <= maxTokens) used += CO.estimateTokens(lines[--from]);
    return [from ? `[${from} older lines left out]` : '', ...lines.slice(from)].filter(Boolean).join('\n');
  };

  const fallbackSummary = (older, priorSummary) => {
    const at = older.findLastIndex((m) => m.compaction);
    return [
      priorSummary,
      at >= 0 ? `Summary the site made when it compacted the chat:\n${older[at].compaction}` : '',
      older.length > at + 1 ? `Outline of the earlier messages (shortened):\n${CO.digest(older.slice(at + 1))}` : '',
    ].filter(Boolean).join('\n\n');
  };

  const olderWork = (older, recent, maxTokens) => {
    const latest = new Map();
    for (const m of older) for (const w of m.work || []) latest.set(w.name, w.body);
    for (const m of recent) for (const w of m.work || []) latest.delete(w.name);
    const out = [];
    let used = 0;
    for (const [name, body] of [...latest].reverse()) {
      used += CO.estimateTokens(body);
      out.push(used <= maxTokens ? `--- ${name} (latest version) ---\n${body}` : `--- ${name}: too large to include, ask me for it ---`);
    }
    return out.reverse().join('\n\n');
  };

  CO.estimateSeed = (messages, mode, leanTokens = 8000, { pendingNotes = 0, ...options } = {}) => {
    if (mode === 'compacted' && CO.compactionAt(messages) < 0) return null;
    const seed = CO.buildSeed({ title: '', from: '', ...options, mode, messages, leanTokens });
    return CO.estimateTokens(seed.text) + CO.estimateTokens(seed.file?.content) + pendingNotes;
  };
  CO.buildSeed = ({ title, from, mode = 'complete', messages, brief = '', since = null, priorSummary = '', draft = '', targetWindow = 128000, leanTokens = 8000 }) => {
    const source = CO.PLATFORMS[from]?.name || from;
    const budget = Math.floor(targetWindow * 0.45);
    const compactedAt = mode === 'compacted' ? CO.compactionAt(messages) : -1;
    if (mode === 'compacted' && compactedAt < 0) mode = 'lean';
    const compacted = compactedAt >= 0;
    const share = CO.mode(mode).share;
    const cap = mode === 'lean' ? leanTokens : Infinity;
    const pool = mode === 'lean' ? CO.slim(messages) : messages;
    let start = compacted ? sinceCompaction(messages) : CO.split(pool, share, cap).older.length;
    let gap = '';
    if (since != null && share < 1 && !compacted) {
      const reach = Math.min(start, since);
      const size = pool.slice(reach).reduce((n, m) => n + CO.messageTokens(m), 0);
      if (size <= Math.min(cap, budget)) start = reach;
      else if (start > since) gap = CO.digest(pool.slice(since, start), 2000);
    }
    const older = pool.slice(0, start);
    const recent = pool.slice(start);
    const verbatim = CO.transcript(recent, budget);
    const small = CO.estimateTokens(verbatim.text) <= INLINE_LIMIT;
    const partial = older.length > 0 || compacted;

    const siteSummary = compacted ? messages[compactedAt].compaction : '';
    const summary = compacted ? siteSummary : brief || fallbackSummary(older, partial ? priorSummary : '');
    const opening = partial ? older.find((m) => m.role === 'user' && !m.text.startsWith(CO.SEED_TAG)) : null;
    const work = partial ? olderWork(older, recent, budget * 0.4) : '';

    const header = `${CO.SEED_TAG}
We are in the middle of a conversation${title ? ` called "${title}"` : ''} that started in ${source}. You are taking over from the previous assistant. This should feel like the same conversation, not a new one.

- First understand what is going on: what I am trying to do, why, where we got to and how we work together. Then pick up mid-stride.
- Treat what follows as your own memory. Keep the same tone, format, language and working style.
- Read every section below before replying. The decisions, rules, preferences and corrections in them still apply.
- Do not recap it back to me, introduce yourself or ask me to repeat anything it answers.
${partial ? '- Earlier parts are summarised. If you need an exact detail that is not here, say so (I can attach the full history). Never invent it.\n' : ''}${draft.trim() ? '- Then answer my next message at the bottom directly.' : '- Reply with one short line saying where we are and the next step, then wait for me.'}`;

    const context = [
      compacted && brief && `=== NOTES FROM THE PREVIOUS ASSISTANT ===\n${brief}`,
      summary && `=== ${compacted ? 'SUMMARY THE PREVIOUS AI MADE WHEN IT COMPACTED THE CHAT' : brief ? 'NOTES FROM THE PREVIOUS ASSISTANT' : 'SUMMARY OF EARLIER'} ===\n${summary}`,
      gap && `=== SINCE THOSE NOTES WERE WRITTEN (outline) ===\n${gap}`,
      opening && `=== HOW I OPENED THE CONVERSATION ===\n${CO.transcript([opening], 1000).text}`,
      work && `=== WORK SO FAR ===\n${work}`,
    ].filter(Boolean).join('\n\n');
    const draftPart = draft.trim() ? `=== MY NEXT MESSAGE ===\n${draft.trim()}` : '';
    const label = partial ? 'THE LATEST PART, WORD FOR WORD' : 'FULL HISTORY';
    const join = (...p) => p.filter(Boolean).join('\n\n');
    const history = (body) => `=== ${label} ===\n${body}\n=== END ===`;
    const result = { omitted: verbatim.omitted, carried: recent, summary: partial ? summary : '' };

    if (small) {
      const text = join(header, context, history(verbatim.text), draftPart);
      return { ...result, text, file: null, inlineText: text };
    }

    const name = `carryover-history - ${CO.safeFileName(title)}.md`;
    const what = verbatim.omitted ? 'the conversation (some middle messages left out for length)' : partial ? 'the latest part of the conversation, word for word' : 'the complete conversation';
    const closing = CO.transcript(recent.slice(-2)).text;
    const quote = recent.length > 2 && !verbatim.omitted && CO.estimateTokens(closing) <= INLINE_LIMIT / 2;
    const body = quote ? CO.transcript(recent.slice(0, -2), budget).text : verbatim.text;
    const text = join(
      header,
      context,
      `The attached file "${name}" holds ${what}${quote ? ', up to the last exchange, which follows below' : '. Its end is where we are now'}. Read all of it before replying.`,
      quote && `=== LAST EXCHANGE, WORD FOR WORD ===\n${closing}\n=== END ===`,
      draftPart
    );
    const inlineText = join(header, context, history(CO.transcript(recent, Math.min(budget, 60000)).text), draftPart);
    const content = `# ${title || 'Conversation'}\nExported from ${source}.\n\n${body}\n`;
    return { ...result, text, file: { name, content }, inlineText };
  };
})((globalThis.CO = globalThis.CO || {}));
