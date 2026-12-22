(function (CO) {
  const WIDE = /[ᄀ-ᇿ぀-ヿ㐀-鿿가-힯豈-﫿]/g;

  CO.estimateTokens = (text) => {
    if (!text) return 0;
    const wide = (text.match(WIDE) || []).length;
    return Math.ceil(wide + (text.length - wide) / 3.8);
  };

  CO.messageTokens = (m) =>
    4 +
    CO.estimateTokens(m.text) +
    (m.attachments || []).reduce((n, a) => n + CO.estimateTokens(a.text), 0);

  CO.conversationTokens = (conv) => (conv?.messages || []).reduce((n, m) => n + CO.messageTokens(m), 0);

  const RULES = {
    claude: [
      [/sonnet[\s-]*5[.-][56]/, 500000],
      [/(opus|sonnet)[\s-]*5|fable[\s-]*5[.-][12]|haiku[\s-]*5[.-]5/, 1000000],
      [/opus[\s-]*4[.-][678]|sonnet[\s-]*4[.-]6|fable/, 500000],
      [/(?:)/, 200000],
    ],
    chatgpt: [
      [/pro/, 400000],
      [/think|o3|o4/, 196000],
      [/mini|instant/, 128000],
      [/(?:)/, 128000],
    ],
    gemini: [[/(?:)/, 1000000]],
    grok: [
      [/heavy|4[.-]?[1-9]|expert/, 256000],
      [/(?:)/, 128000],
    ],
    kimi: [[/(?:)/, 128000]],
    qwen: [[/(?:)/, 256000]],
  };

  CO.FREE_WINDOWS = { chatgpt: 27000, claude: 200000, gemini: 32000, grok: 32000, kimi: 128000, qwen: 256000 };

  CO.contextWindow = (platform, model, override, plan) => {
    if (override > 0) return override;
    const m = String(model || '').toLowerCase();
    const size = (RULES[platform] || [[/(?:)/, 128000]]).find(([re]) => re.test(m))[1];
    return plan === 'free' ? Math.min(size, CO.FREE_WINDOWS[platform] || size) : size;
  };

  CO.ESTIMATES = {
    chatgpt: { session: 80, hours: 5, week: 800 },
    claude: { session: 45, hours: 5, week: 450 },
    gemini: { session: 60, hours: 5, week: 600 },
    grok: { session: 40, hours: 5, week: 400 },
    kimi: { session: 50, hours: 5, week: 500 },
    qwen: { session: 100, hours: 5, week: 1000 },
  };
  CO.FREE_ESTIMATES = {
    chatgpt: { session: 10, hours: 5, week: 100 },
    claude: { session: 15, hours: 5, week: 150 },
    gemini: { session: 20, hours: 5, week: 200 },
    grok: { session: 10, hours: 5, week: 100 },
    kimi: { session: 20, hours: 5, week: 200 },
    qwen: { session: 100, hours: 5, week: 1000 },
  };
  CO.estimateFor = (platform, settings) =>
    (settings?.plans?.[platform] === 'free' ? CO.FREE_ESTIMATES : CO.ESTIMATES)[platform] || CO.ESTIMATES.claude;
  CO.planFor = (platform, settings) => {
    const own = settings?.limits?.[platform] || {};
    const base = CO.estimateFor(platform, settings);
    return { session: own.session || base.session, hours: own.hours || base.hours, week: own.week || base.week };
  };

  CO.WINDOW_CHOICES = [8000, 32000, 128000, 200000, 400000, 500000, 1000000, 2000000];

  CO.contextTokens = (conv) => {
    const messages = conv?.messages || [];
    const at = messages.findLastIndex((m) => m.compaction);
    const summary = at < 0 ? 0 : CO.estimateTokens(messages[at].compaction);
    return summary + CO.conversationTokens({ messages: messages.slice(at + 1) });
  };

  CO.meterState = (conv, windowTokens, draft = '', { warnPercent = 50, redPercent = 65, limitTokens = 0 } = {}) => {
    const context = CO.contextTokens(conv);
    const used = context + CO.estimateTokens(draft);
    const limit = Math.round(Math.min((windowTokens * redPercent) / 100, limitTokens || Infinity));
    const compacted = !!conv?.messages?.some((m) => m.compaction);
    const exchanges = (conv?.messages || []).filter((m) => m.role === 'user').length;
    const perExchange = exchanges ? CO.conversationTokens(conv) / exchanges : 0;
    const over = used >= limit || compacted;
    const warnAt = Math.round(Math.min((windowTokens * warnPercent) / 100, limit * 0.8));
    return {
      used,
      total: windowTokens,
      limit,
      warnAt,
      compacted,
      over,
      percent: Math.min(100, Math.round((used / windowTokens) * 100)),
      tier: over ? 'crit' : used >= warnAt ? 'warn' : 'ok',
      messagesLeft: perExchange ? Math.max(0, Math.floor((limit - used) / perExchange)) : null,
    };
  };

  CO.recentSends = (chats, log, platform, since) => {
    let indexed = 0;
    for (const c of chats)
      if (c.platform === platform)
        for (const m of c.messages || []) if (m.role === 'user' && m.time >= since) indexed++;
    return Math.max(indexed, log.filter((t) => t >= since).length);
  };
})((globalThis.CO = globalThis.CO || {}));
