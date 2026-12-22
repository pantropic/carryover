(function (CO) {
  const json = async (url, init = {}) => {
    const res = await fetch(url, { credentials: 'include', ...init });
    if (!res.ok) throw Object.assign(new Error(`${res.status} from ${url}`), { status: res.status });
    return res.json();
  };
  const time = (v) => (typeof v === 'number' ? (v < 1e11 ? v * 1000 : v) : Date.parse(v) || 0);
  const all = (sel) => [...document.querySelectorAll(sel)];

  const fromDom = (userSel, botSel) => {
    const turns = () => all(`${userSel}, ${botSel}`).filter((el, _, list) => !list.some((o) => o !== el && o.contains(el)));
    const read = () =>
      turns()
        .map((el) => ({ role: el.matches(userSel) ? 'user' : 'assistant', text: el.innerText.trim(), attachments: [] }))
        .filter((m) => m.text);
    read.count = () => turns().length;
    return read;
  };

  let gptToken = null;
  const gpt = async (path, init = {}, retry = true) => {
    gptToken ||= (await json('/api/auth/session')).accessToken;
    return json(`/backend-api/${path}`, {
      ...init,
      headers: { authorization: `Bearer ${gptToken}`, 'content-type': 'application/json' },
    }).catch((e) => {
      if (e.status !== 401) throw e;
      gptToken = null;
      if (retry) return gpt(path, init, false);
      throw e;
    });
  };

  const parseChatGPT = (data) => {
    const path = [];
    for (let n = data.mapping?.[data.current_node]; n; n = data.mapping[n.parent]) path.unshift(n);
    const messages = [];
    let model = data.default_model_slug || '';
    for (const { message: m } of path) {
      if (!m || m.metadata?.is_visually_hidden_from_conversation) continue;
      const role = m.author?.role;
      const c = m.content || {};
      let text = (c.parts || []).filter((p) => typeof p === 'string').join('\n').trim() || (c.text || '').trim();
      if (role === 'assistant' && m.recipient && m.recipient !== 'all') {
        if (!/^canmore\./.test(m.recipient)) continue;
        try {
          const doc = JSON.parse(text);
          text = doc.content ? `[Canvas: ${doc.name || 'document'}]\n${doc.content}` : `[Canvas edit]\n${(doc.updates || []).map((u) => u.replacement).join('\n')}`;
        } catch { }
      } else if (role !== 'user' && role !== 'assistant') continue;
      else if (['thoughts', 'reasoning_recap'].includes(c.content_type)) continue;
      const attachments = (m.metadata?.attachments || []).map((a) => ({ name: a.name || 'file' }));
      if (m.metadata?.model_slug) model = m.metadata.model_slug;
      if (!text && !attachments.length) continue;
      const last = messages.at(-1);
      if (last && last.role === role && role === 'assistant') last.text += `\n\n${text}`;
      else messages.push({ role, text, attachments, time: time(m.create_time) });
    }
    return { title: data.title || 'Untitled', model, messages };
  };

  const chatgptPlan = (data) => {
    const accounts = Object.values(data?.accounts || {});
    const type = (data?.accounts?.default || (accounts.length === 1 ? accounts[0] : null))?.account?.plan_type;
    return type ? (/free|guest/i.test(type) ? 'free' : 'paid') : null;
  };

  let claudeOrg = null;
  const org = async () => {
    claudeOrg ||=
      document.cookie.match(/(?:^|;\s*)lastActiveOrg=([\w-]+)/)?.[1] ||
      (await json('/api/organizations')).find((o) => o.capabilities?.includes('chat'))?.uuid;
    return `/api/organizations/${claudeOrg}`;
  };

  const compactionText = (m) => {
    const out = [];
    const take = (v) => {
      if (typeof v === 'string') out.push(v);
      else if (Array.isArray(v)) v.forEach(take);
      else if (v && typeof v === 'object') take(v.text ?? v.summary ?? v.content);
    };
    take(m.compaction_summary);
    if (!out.length) for (const b of m.content || []) if (/compact/i.test(b.type || '')) take(b.compaction_summary ?? b);
    return out.join('\n').trim() || undefined;
  };

  const claudeChat = async (id) => {
    const query = `chat_conversations/${id}?tree=True&rendering_mode=messages&render_all_tools=true`;
    try {
      return await json(`${await org()}/${query}`);
    } catch (e) {
      if (e.status !== 403 && e.status !== 404) throw e;
      for (const o of await json('/api/organizations')) {
        const data = await json(`/api/organizations/${o.uuid}/${query}`).catch(() => null);
        if (data) return (claudeOrg = o.uuid), data;
      }
      throw e;
    }
  };

  const parseClaude = (data) => {
    let list = data.chat_messages || [];
    if (data.current_leaf_message_uuid) {
      const byId = new Map(list.map((m) => [m.uuid, m]));
      const path = [];
      for (let m = byId.get(data.current_leaf_message_uuid); m; m = byId.get(m.parent_message_uuid)) path.unshift(m);
      if (path.length) list = path;
    }
    const artifacts = new Map();
    const messages = list.map((m) => {
      const text = [];
      const work = [];
      for (const b of m.content || [{ type: 'text', text: m.text }]) {
        if (b.type === 'text' && b.text) text.push(b.text);
        if (b.type === 'tool_use' && b.name === 'artifacts' && b.input) {
          const a = b.input;
          let body = a.content;
          if (a.command === 'update' && artifacts.has(a.id)) body = artifacts.get(a.id).replace(a.old_str || '', () => a.new_str || '');
          if (body) {
            artifacts.set(a.id, body);
            text.push(`[Artifact: ${a.title || a.id}]\n\`\`\`\n${body}\n\`\`\``);
            work.push({ name: `Artifact ${a.id}`, body });
          }
        }
        if (b.type === 'tool_use' && b.name === 'create_file' && b.input?.file_text) {
          work.push({ name: b.input.path, body: b.input.file_text });
          text.push(`[File: ${b.input.path}]\n\`\`\`\n${b.input.file_text}\n\`\`\``);
        }
      }
      return {
        role: m.sender === 'human' ? 'user' : 'assistant',
        text: text.join('\n\n').trim(),
        attachments: [
          ...(m.attachments || []).map((a) => ({ name: a.file_name || 'pasted text', text: a.extracted_content || '' })),
          ...((m.files?.length ? m.files : m.files_v2) || []).map((f) => ({ name: f.file_name || 'file' })),
        ],
        time: time(m.created_at),
        work: work.length ? work : undefined,
        compaction: compactionText(m),
      };
    });
    return { title: data.name || 'Untitled', model: data.model || '', messages: messages.filter((m) => m.text || m.attachments.length || m.compaction) };
  };

  const scrollBack = async (sel) => {
    for (let count = 0, tries = 0; tries < 40; tries++) {
      document.querySelector(sel)?.scrollIntoView();
      await CO.sleep(700);
      const n = all(sel).length;
      if (n === count) break;
      count = n;
    }
  };

  const grokApi = (path, init) => json(`/rest/app-chat/${path}`, init);
  const parseGrok = (responses) => ({
    model: responses.findLast((r) => r.model)?.model || '',
    messages: [...responses]
      .sort((a, b) => time(a.createTime) - time(b.createTime))
      .map((r) => ({
        role: /human|user/i.test(r.sender) ? 'user' : 'assistant',
        text: (r.message || '').replace(/<grok:render[\s\S]*?<\/grok:render>/g, '').trim(),
        attachments: (r.fileAttachmentsMetadata || []).map((f) => ({ name: f.fileName || 'file' })),
        time: time(r.createTime),
      }))
      .filter((m) => m.text || m.attachments.length),
  });

  CO.parsers = { chatgpt: parseChatGPT, claude: parseClaude, grok: parseGrok };
  CO.chatgptPlan = chatgptPlan;

  const adapters = {
    chatgpt: {
      chatId: (url) => url.pathname.match(/\/c\/([\w-]+)/)?.[1] || null,
      composer: ['#prompt-textarea', 'div.ProseMirror[contenteditable="true"]', 'textarea'],
      send: ['button[data-testid="send-button"]', '#composer-submit-button'],
      stop: ['button[data-testid="stop-button"]'],
      dom: fromDom('[data-message-author-role="user"]', '[data-message-author-role="assistant"]'),
      model: () => document.querySelector('[data-testid="model-switcher-dropdown-button"]')?.innerText.trim() || '',
      load: async (id) => parseChatGPT(await gpt(`conversation/${id}`)),
      plan: async () => chatgptPlan(await gpt('accounts/check/v4-2023-04-27').catch(() => gpt('accounts/check/'))),
      list: async (offset) => {
        const d = await gpt(`conversations?offset=${offset}&limit=50&order=updated`);
        return { items: d.items.map((c) => ({ id: c.id, title: c.title, updated: time(c.update_time) })), more: offset + d.items.length < d.total && d.items.length > 0 };
      },
      remove: (id) => gpt(`conversation/${id}`, { method: 'PATCH', body: JSON.stringify({ is_visible: false }) }),
      archive: (id) => gpt(`conversation/${id}`, { method: 'PATCH', body: JSON.stringify({ is_archived: true }) }),
    },
    claude: {
      chatId: (url) => url.pathname.match(/\/chat\/([\w-]+)/)?.[1] || null,
      composer: ['[data-testid="chat-input"][contenteditable="true"]', 'div.ProseMirror[contenteditable="true"]'],
      send: ['button[aria-label="Send message" i]', 'button[aria-label*="send" i]'],
      stop: ['button[aria-label="Stop response" i]', 'button[aria-label*="stop" i]'],
      dom: fromDom('[data-testid="user-message"]', '.font-claude-response, .font-claude-message'),
      model: () => document.querySelector('[data-testid="model-selector-dropdown"]')?.innerText.trim() || '',
      load: async (id) => parseClaude(await claudeChat(id)),
      list: async (offset) => {
        const d = await json(`${await org()}/chat_conversations?limit=50&offset=${offset}`);
        const rows = Array.isArray(d) ? d : d.data || [];
        return { items: rows.map((c) => ({ id: c.uuid, title: c.name || 'Untitled', updated: time(c.updated_at) })), more: rows.length === 50 };
      },
      remove: async (id) => {
        const res = await fetch(`${await org()}/chat_conversations/${id}`, { method: 'DELETE', credentials: 'include' });
        if (!res.ok) throw new Error(`Delete failed (${res.status})`);
      },
      plan: async () => {
        const list = await json('/api/organizations');
        await org();
        const mine = list.find((o) => o.uuid === claudeOrg) || list[0];
        if (!mine?.capabilities) return null;
        return mine.capabilities.some((c) => /pro|max|raven|team|enterprise/i.test(c)) ? 'paid' : 'free';
      },
      planUsage: async () => {
        const d = await json(`${await org()}/usage`);
        const limit = (kind) => d.limits?.find((l) => l.kind === kind);
        return [
          ['Current session', d.five_hour ?? limit('session')],
          ['Weekly limit', d.seven_day ?? limit('weekly_all')],
        ]
          .map(([label, v]) => ({ label, percent: Math.round(v?.utilization ?? v?.percent), resets: time(v?.resets_at) }))
          .filter((row) => Number.isFinite(row.percent));
      },
    },
    gemini: {
      chatId: (url) => url.pathname.match(/\/(?:app|gem\/[\w-]+)\/([\w-]{8,})/)?.[1] || null,
      composer: ['.ql-editor[contenteditable="true"]', 'rich-textarea [contenteditable="true"]'],
      send: ['button.send-button', 'button[aria-label*="send" i]'],
      stop: ['button.send-button.stop', 'button[aria-label*="stop" i]'],
      dom: fromDom('user-query', 'model-response message-content'),
      model: () => document.querySelector('[data-test-id="bard-mode-menu-button"]')?.innerText.trim() || '',
      loadOlder: async () => {
        const first = document.querySelector('user-query');
        if (!first) return;
        for (let count = 0, tries = 0; tries < 40; tries++) {
          document.querySelector('user-query').scrollIntoView();
          await CO.sleep(700);
          const n = all('user-query').length;
          if (n === count) break;
          count = n;
        }
      },
      listDom: () =>
        all('[data-test-id="conversation"]').map((el) => {
          const href = el.getAttribute('href') || el.querySelector('a')?.getAttribute('href') || '';
          const id = href.split('/').pop() || (el.getAttribute('jslog') || '').match(/c_([0-9a-f]+)/)?.[1];
          return id ? { id, title: el.innerText.trim() } : null;
        }).filter(Boolean),
    },
    kimi: {
      chatId: (url) => url.pathname.match(/\/chat\/([\w-]+)/)?.[1] || null,
      composer: ['.chat-input-editor[contenteditable="true"]'],
      send: ['.send-button-container:not(.disabled):not(.stop)'],
      stop: ['.send-button-container.stop'],
      dom: fromDom('.chat-content-item-user', '.chat-content-item-assistant'),
      model: () => document.querySelector('.current-model .name')?.innerText.trim() || '',
      loadOlder: () => scrollBack('.chat-content-item-user'),
    },
    qwen: {
      chatId: (url) => url.pathname.match(/\/c\/([\w-]+)/)?.[1] || null,
      composer: ['textarea.message-input-textarea'],
      send: ['button.send-button', '.chat-prompt-send-button button'],
      stop: ['button.stop-button', '.stop-button'],
      dom: fromDom('.chat-user-message', '.chat-response-message-render-flow'),
      model: () => document.querySelector('.wms-trigger')?.innerText.trim() || '',
      loadOlder: () => scrollBack('.chat-user-message'),
    },
    grok: {
      chatId: (url) => url.pathname.match(/\/(?:c|chat)\/([\w-]+)/)?.[1] || null,
      composer: ['.ProseMirror[contenteditable="true"]', '.tiptap[contenteditable="true"]', '[data-lexical-editor="true"]', 'textarea', '[role="textbox"][contenteditable="true"]'],
      send: ['button[aria-label="Submit"]', 'button[type="submit"]'],
      stop: ['button[aria-label*="stop" i]'],
      dom: fromDom('[data-testid="user-message"]', '[data-testid="assistant-message"]'),
      model: () => document.querySelector('[data-testid="model-selector"], button[aria-label="Model select"]')?.innerText.trim() || '',
      load: async (id) => {
        const nodes = (await grokApi(`conversations/${id}/response-node`)).responseNodes || [];
        const d = await grokApi(`conversations/${id}/load-responses`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ responseIds: nodes.map((n) => n.responseId) }),
        });
        return parseGrok(d.responses || []);
      },
      list: async (offset, token) => {
        const d = await grokApi(`conversations?pageSize=60${token ? `&pageToken=${encodeURIComponent(token)}` : ''}`);
        return { items: (d.conversations || []).map((c) => ({ id: c.conversationId, title: c.title, updated: time(c.modifyTime) })), token: d.nextPageToken, more: !!d.nextPageToken };
      },
      remove: async (id) => {
        const res = await fetch(`/rest/app-chat/conversations/soft/${id}`, { method: 'DELETE', credentials: 'include' });
        if (!res.ok) throw new Error(`Delete failed (${res.status})`);
      },
    },
  };

  CO.platformFor = (hostname) => {
    const id = Object.keys(CO.PLATFORMS).find((k) => hostname === CO.PLATFORMS[k].host || hostname === CO.PLATFORMS[k].alias);
    if (!id) return null;
    const a = adapters[id];
    return {
      ...a,
      id,
      name: CO.PLATFORMS[id].name,
      conversation: async (chatId, { complete = false } = {}) => {
        let readError = '';
        if (a.load && chatId) {
          try {
            const c = await a.load(chatId);
            if (c.messages.length) return { ...c, platform: id, id: chatId, title: c.title || document.title, source: 'api' };
          } catch (e) {
            readError = e.message;
            console.warn('[CarryOver] reading from the page instead:', e.message);
          }
        }
        if (complete) await a.loadOlder?.();
        const title = document.title.replace(/\s*[-|–]\s*(ChatGPT|Claude|Gemini|Grok|Google Gemini|Kimi|Qwen)\s*$/i, '');
        return { platform: id, id: chatId, title, model: a.model(), messages: a.dom(), source: 'page', readError };
      },
    };
  };
})((globalThis.CO = globalThis.CO || {}));
