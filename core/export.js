(function (CO) {
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
  const who = (m) => (m.role === 'user' ? 'You' : 'Assistant');
  const files = (m) => (m.attachments || []).map((a) => a.name).join(', ');

  const formats = {
    md: {
      mime: 'text/markdown',
      one: (c) =>
        `# ${c.title}\n\n${c.messages.map((m) => `## ${who(m)}\n\n${m.text}${files(m) ? `\n\n_Attachments: ${files(m)}_` : ''}`).join('\n\n')}\n`,
    },
    txt: {
      mime: 'text/plain',
      one: (c) => `${c.title}\n\n${c.messages.map((m) => `${who(m)}:\n${m.text}`).join('\n\n')}\n`,
    },
    json: { mime: 'application/json' },
    html: {
      mime: 'text/html',
      one: (c) =>
        `<article><h1>${esc(c.title)}</h1>${c.messages
          .map((m) => `<section class="${m.role === 'user' ? 'user' : 'assistant'}"><h3>${who(m)}</h3><div>${esc(m.text)}</div></section>`)
          .join('')}</article>`,
    },
  };

  CO.exportChats = (chats, format) => {
    const f = formats[format];
    let body;
    if (format === 'json') body = JSON.stringify(chats, null, 2);
    else if (format === 'html')
      body = `<!doctype html><meta charset="utf-8"><title>${esc(chats[0]?.title || 'Chats')}</title><style>body{font:15px/1.55 system-ui;max-width:760px;margin:32px auto;padding:0 16px}section{padding:12px 16px;border-radius:10px;margin:12px 0}.user{background:#eef2ff}.assistant{background:#f6f6f4}section div{white-space:pre-wrap;overflow-wrap:anywhere}h3{margin:0 0 6px;font-size:13px}article+article{break-before:page}</style>${chats.map(f.one).join('')}`;
    else body = chats.map(f.one).join('\n---\n\n');
    const base = chats.length === 1 ? CO.safeFileName(chats[0].title) : `chats-${chats.length}`;
    return { name: `${base}.${format}`, mime: f.mime, body };
  };
})((globalThis.CO = globalThis.CO || {}));
