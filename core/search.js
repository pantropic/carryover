(function (CO) {
  const snippet = (text, term) => {
    const i = text.toLowerCase().indexOf(term);
    if (i < 0) return text.slice(0, 120);
    return `${i > 50 ? '…' : ''}${text.slice(Math.max(0, i - 50), i + 110)}`.replace(/\s+/g, ' ');
  };

  CO.parseQuery = (q) => {
    const include = [];
    const exclude = [];
    for (const [, neg, phrase, word] of String(q || '').matchAll(/(-?)(?:"([^"]*)"|(\S+))/g)) {
      const term = (phrase ?? word).toLowerCase();
      if (term) (neg ? exclude : include).push(term);
    }
    return { include, exclude };
  };

  CO.search = (chats, query, { any = false, titlesOnly = false, role = 'all', platform = 'all', since = 0 } = {}) => {
    const { include, exclude } = CO.parseQuery(query);
    const out = [];
    for (const c of chats) {
      if (platform !== 'all' && c.platform !== platform) continue;
      if (since && (c.updated || 0) < since) continue;
      const msgs = titlesOnly ? [] : (c.messages || []).filter((m) => role === 'all' || m.role === role);
      const title = (c.title || '').toLowerCase();
      const hay = `${title}\n${msgs.map((m) => m.text).join('\n')}`.toLowerCase();
      if (exclude.some((t) => hay.includes(t))) continue;
      if (include.length && !include[any ? 'some' : 'every']((t) => hay.includes(t))) continue;
      const matches = include.length
        ? msgs.filter((m) => include.some((t) => m.text.toLowerCase().includes(t)))
        : [];
      out.push({
        chat: c,
        matches: matches.length,
        snippet: matches.length ? snippet(matches[0].text, include.find((t) => matches[0].text.toLowerCase().includes(t))) : '',
      });
    }
    return out.sort((a, b) => (b.chat.updated || 0) - (a.chat.updated || 0));
  };

  const day = (ts) => {
    const d = new Date(ts);
    return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;
  };

  CO.usageStats = (chats, now = Date.now()) => {
    const perDay = {};
    const hours = new Array(24).fill(0);
    let sent = 0, inChars = 0, outChars = 0;
    for (const c of chats)
      for (const m of c.messages || []) {
        if (m.role !== 'user') {
          outChars += m.text.length;
          continue;
        }
        sent++;
        inChars += m.text.length;
        const ts = m.time || c.updated;
        if (!ts) continue;
        perDay[day(ts)] = (perDay[day(ts)] || 0) + 1;
        hours[new Date(ts).getHours()]++;
      }
    const back = (n) => {
      const d = new Date(now);
      d.setDate(d.getDate() - n);
      return perDay[day(d.getTime())] || 0;
    };
    let streak = 0;
    for (let i = back(0) ? 0 : 1; back(i); i++) streak++;
    const last = (n) => Array.from({ length: n }, (_, i) => back(n - 1 - i));
    const sum = (a) => a.reduce((x, y) => x + y, 0);
    return {
      sent, inChars, outChars, streak,
      today: back(0),
      week: sum(last(7)),
      month: sum(last(30)),
      days: last(30),
      busiestHour: sent ? hours.indexOf(Math.max(...hours)) : null,
      chats: chats.length,
    };
  };
})((globalThis.CO = globalThis.CO || {}));
