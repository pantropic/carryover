(function (CO) {
  const PENDING_TTL = 10 * 60 * 1000;

  CO.createApp = async (platform) => {
    const store = CO.store;
    const { h } = CO.ui;
    const app = { platform, current: null, busy: false, settings: await store.settings() };
    app.chatId = () => platform.chatId(new URL(location.href));

    let loading = null;
    app.refresh = () =>
      (loading ||= (async () => {
        const id = app.chatId();
        try {
          const conv = id || platform.dom().length ? await platform.conversation(id) : { messages: [] };
          if (id !== app.chatId()) return;
          app.current = conv;
          if (id && conv.messages.length) {
            const { source, readError, ...chat } = conv;
            const old = await store.getChat(platform.id, id);
            if (source === 'page' && old?.messages?.length > chat.messages.length) delete chat.messages;
            await store.putChat({ ...chat, updated: conv.messages.at(-1).time || old?.updated || Date.now() });
          }
          await readNotes(id, conv);
        } finally {
          loading = null;
        }
      })());

    app.conversation = async () => {
      await app.refresh();
      return app.current || { messages: [] };
    };

    let detected = null;
    app.detectedPlan = () => detected;
    app.model = () => platform.model() || app.current?.model || '';
    app.plan = () => app.settings.plans[platform.id] || detected || (platform.id === 'claude' ? 'free' : 'paid');
    app.planOf = (id) => app.settings.plans[id] || app.settings.seenPlans[id];
    app.autoWindow = (model = app.model()) => CO.contextWindow(platform.id, model, 0, app.plan());
    app.setPlan = async (plan) => {
      const { windows, limits, plans } = await store.settings();
      delete windows[platform.id];
      delete limits[platform.id];
      const next = { ...plans };
      if (plan === 'auto') delete next[platform.id];
      else next[platform.id] = plan;
      await store.saveSettings({ windows, limits, plans: next });
      await app.reloadSettings();
      meter.replyFinished();
      meter.update();
    };
    app.state = () =>
      CO.meterState(
        app.current,
        app.settings.windows[platform.id] || app.autoWindow(),
        CO.dom.read(CO.dom.composer(platform)),
        app.settings
      );

    const logKey = `sends:${platform.id}`;
    const logSend = async () => {
      const week = Date.now() - 7 * 864e5;
      await store.set(logKey, [...(await store.get(logKey, [])).filter((t) => t > week), Date.now()]);
    };
    app.usage = async () => {
      if (platform.planUsage) return platform.planUsage();
      const plan = CO.planFor(platform.id, { ...app.settings, plans: { [platform.id]: app.plan() } });
      const chats = await store.chats();
      const log = await store.get(logKey, []);
      const row = (label, hours, max) => {
        const sent = CO.recentSends(chats, log, platform.id, Date.now() - hours * 36e5);
        return { label, text: `${sent} of ~${max} messages`, percent: Math.min(100, Math.round((sent / max) * 100)), estimate: true };
      };
      return [row(`Current session (${plan.hours}h)`, plan.hours, plan.session), row('Weekly limit', 168, plan.week)];
    };

    app.reloadSettings = async () => {
      app.settings = await store.settings();
      meter.update();
    };

    const historyKey = (id) => `inherited:${CO.chatKey(platform.id, id)}`;
    const loadHistory = async (id) => {
      const saved = id ? await store.get(historyKey(id), null) : null;
      if (Array.isArray(saved)) return { archive: saved, carried: saved, summary: '' };
      return saved || { archive: [], carried: [], summary: '' };
    };
    app.fullHistory = async () => (await loadHistory(app.chatId())).archive;

    const notesKey = (id) => `notes:${CO.chatKey(platform.id, id)}`;
    const ownMessages = (conv, history) => CO.cleanMessages(conv.messages, history.archive).slice(history.archive.length);
    const readNotes = async (id, conv) => {
      const saved = id ? await store.get(notesKey(id), null) : null;
      const own = saved ? ownMessages(conv, await loadHistory(id)) : [];
      const at = CO.checkpointIndex(own, saved);
      app.notes = at < 0 ? null : { time: saved.time, newer: own.length - at };
    };

    const askNotes = async (composer, prompt, draft, id) => {
      const mark = CO.dom.replyMark(platform);
      const read = () => (platform.load && id ? platform.load(id).then((c) => c.messages).catch(() => null) : Promise.resolve(null));
      const earlier = await read();
      const asked = earlier ? CO.briefRequests(earlier) : null;
      if (!(await CO.dom.write(composer, prompt)) || !(await CO.dom.send(platform))) {
        await CO.dom.write(composer, draft);
        return '';
      }

      const control = {};
      const bar = h('div', { class: 'reminder card waiting', role: 'status' },
        h('b', {}, `Waiting for ${platform.name} to finish the notes`),
        h('div', { class: 'sub' }, 'This moves on by itself. If the reply has finished and nothing happens, press Continue.'),
        h('div', { class: 'row', style: 'margin-top:8px' },
          h('button', { class: 'primary', onclick: () => (control.use = true) }, 'Continue'),
          h('button', { onclick: () => (control.cancelled = true) }, 'Cancel')));
      CO.ui.root().append(bar);

      let fromSite = '';
      let checking = false;
      const check = async () => {
        if (checking || asked == null) return;
        checking = true;
        const messages = await read();
        checking = false;
        const brief = messages && CO.newBrief(messages, asked);
        if (brief) [fromSite, control.use] = [brief, true];
      };
      const poll = setInterval(check, 6000);
      try {
        const reply = await CO.dom.waitForReply(platform, mark, { timeout: 10 * 60000, stall: 60000, control, complete: CO.briefDone });
        if (control.cancelled) return null;
        if (fromSite) return fromSite;
        const messages = asked == null ? null : await read();
        return (messages && CO.newBrief(messages, asked)) || CO.extractBrief(reply);
      } finally {
        clearInterval(poll);
        bar.remove();
      }
    };
    const restoreDraft = async (draft) => {
      const composer = CO.dom.composer(platform);
      if (draft && composer && !CO.dom.read(composer).trim()) await CO.dom.write(composer, draft);
    };

    app.saveNotes = async ({ auto = false } = {}) => {
      const id = app.chatId();
      const composer = CO.dom.composer(platform);
      if (app.busy || CO.dom.generating(platform)) return auto || CO.ui.toast('Wait for the current reply to finish.');
      if (!id || !composer) return auto || CO.ui.toast('Open a saved conversation first.');
      const draft = CO.dom.read(composer);
      if (auto && draft.trim()) return;
      app.busy = true;
      meter.update();
      const status = CO.ui.toast(`Saving notes: asking ${platform.name}. Keep this tab open…`, 0);
      try {
        const conv = await platform.conversation(id, { complete: true });
        const own = ownMessages(conv, await loadHistory(id));
        if (!own.length) return CO.ui.toast('There is nothing to take notes on yet.');
        const brief = await askNotes(composer, CO.briefPrompt({ checkpoint: true }), draft, id);
        await restoreDraft(draft);
        if (brief === null) return CO.ui.toast('Cancelled.');
        if (!brief) return CO.ui.toast('No notes came back. If you are at your limit, move the chat instead.', 8000);
        await store.set(notesKey(id), { brief, mark: CO.markOf(own.at(-1)), time: Date.now() });
        app.notes = { time: Date.now(), newer: 0 };
        CO.ui.toast('Notes saved. They will be used if this AI can no longer write them.', 7000);
      } catch (e) {
        console.error('[CarryOver]', e);
        CO.ui.toast(`Could not save notes: ${e.message}`, 8000);
      } finally {
        status.remove();
        app.busy = false;
        meter.update();
      }
    };

    app.attachHistory = async () => {
      const archive = await app.fullHistory();
      if (!archive.length) return CO.ui.toast('This chat was not started by a handoff.');
      const { text } = CO.transcript(archive);
      const name = 'carryover-history - full.md';
      if (await CO.dom.attach(platform, name, text)) CO.ui.toast(`Full history attached (about ${CO.fmtTokens(CO.estimateTokens(text))} tokens). Add your question and send.`, 8000);
      else CO.dom.download(name, 'text/markdown', text), CO.ui.toast('Could not attach it here. The file was downloaded instead.', 8000);
    };

    app.carryDialog = (target = platform.id) => {
      if (app.busy) return CO.ui.toast('Already working on a handoff.');
      if (app.chaining) return CO.ui.toast('Stop the prompt chain first.');
      if (!app.current?.messages.length && !platform.dom().length) return CO.ui.toast('This chat has no messages to carry forward yet.');
      const messages = app.current?.messages || [];
      const full = (!!messages.length && app.state().percent >= 95) || app.usageReported >= 100;
      const compacted = CO.compactionAt(messages) >= 0;
      let chosen = target;

      const go = h('button', { class: 'primary big', onclick: () => (modal.close(), app.carry(chosen, radios.find((r) => r.checked)?.value, ask.checked)) });
      const tiles = Object.entries(CO.PLATFORMS).map(([id, p]) =>
        h('button', { class: 'tile', role: 'radio', 'data-id': id, onclick: () => pick(id) },
          h('span', { class: 'dot', style: `background:${p.color}` }),
          h('span', {}, p.name, h('small', {}, id === platform.id ? 'new chat here' : 'switch AI'))));
      const pick = (id) => {
        chosen = id;
        tiles.forEach((t) => t.setAttribute('aria-checked', String(t.dataset.id === id)));
        go.textContent = `Continue in ${id === platform.id ? 'a new ' : ''}${CO.PLATFORMS[id].name}${id === platform.id ? ' chat' : ''} →`;
        count();
      };

      const usual = app.settings.carryMode === 'compacted' && !compacted ? 'lean' : app.settings.carryMode;
      const radios = CO.MODES.map((m) => h('input', { type: 'radio', name: 'co-mode', value: m.id, checked: m.id === usual, disabled: m.id === 'compacted' && !compacted }));
      const unread = app.current?.source === 'page' && app.current.readError;
      const missing = platform.id !== 'claude' ? `${platform.name} does not let an extension read compacted notes.`
        : unread ? `Claude would not give this chat's data (${unread.slice(0, 60)}), so only the page was read. Refresh and try again.`
        : 'No compacted summary found in this chat.';

      const ask = h('input', { type: 'checkbox', checked: app.settings.askBrief && !full });
      const step = (n, label) => h('div', { class: 'step' }, h('i', {}, String(n)), label);

      const costs = CO.MODES.map(() => h('span', { class: 'sub' }));
      const basis = h('div', { class: 'sub' }, 'Counting this chat…');
      let fresh = false;
      let latest = 0;
      const count = async () => {
        if (!fresh) return;
        const run = ++latest;
        const id = app.chatId();
        const before = await loadHistory(id);
        const saved = id ? await store.get(notesKey(id), null) : null;
        if (run !== latest) return;
        const all = CO.cleanMessages(app.current?.messages || [], before.archive);
        const own = all.slice(before.archive.length);
        const seen = [...before.carried, ...own];
        const at = CO.checkpointIndex(own, saved);
        const composer = CO.dom.composer(platform);
        const draft = composer ? CO.dom.read(composer) : '';
        const targetWindow = CO.contextWindow(chosen, '', app.settings.windows[chosen], app.planOf(chosen));
        CO.MODES.forEach((m, i) => {
          const list = m.id === 'complete' ? all : seen;
          const useSaved = !ask.checked && at >= 0;
          const size = all.length ? CO.estimateSeed(list, m.id, app.settings.leanTokens, {
            targetWindow, draft, priorSummary: before.summary,
            brief: ask.checked ? '(notes)' : useSaved ? saved.brief : '',
            since: useSaved ? list.length - own.length + at : null,
            pendingNotes: ask.checked ? CO.estimateTokens(saved?.brief) || Math.min(m.share >= 1 ? 2000 : 4000, CO.conversationTokens({ messages: list })) : 0,
          }) : null;
          costs[i].textContent = size == null ? '' : `  about ${CO.fmtTokens(size)} tokens`;
        });
        basis.textContent = `Estimated just now from ${all.length} messages${app.current?.source === 'page' ? ' loaded on screen' : ''}.${ask.checked ? ' Includes a guess for the notes still to be written.' : ''}`;
      };
      ask.addEventListener('change', count);

      const modal = CO.ui.modal(
        'Carry this chat forward',
        step(1, 'Where do you want to continue?'),
        h('div', { class: 'tiles', role: 'radiogroup', 'aria-label': 'Continue in' }, tiles),
        step(2, 'How much should come along?'),
        CO.MODES.map((m, i) =>
          h('label', { class: 'item choice' }, radios[i],
            h('div', {}, h('b', {}, `${i + 1}. ${m.name}`), costs[i],
              h('div', { class: 'sub' }, m.id === 'compacted' && !compacted ? missing : m.detail)))),
        basis,
        h('label', { class: 'row', style: 'flex-wrap:nowrap;align-items:flex-start' }, ask,
          h('div', {}, `Ask ${platform.name} to write the notes first`,
            h('div', { class: 'sub' }, 'Adds one message to this chat. Untick if you have hit your limit.'))),
        app.notes ? h('div', { class: 'note' }, `Notes saved ${Math.max(0, Math.round((Date.now() - app.notes.time) / 60000))} min ago (${app.notes.newer} messages since). They are used if you untick the box or no new notes come back.`) : null,
        h('div', { class: 'sub' }, 'Anything unsent in your message box goes along. Images and other uploads cannot be moved; re-attach them if needed.'),
        go
      );
      pick(chosen);
      app.refresh().catch((e) => console.warn('[CarryOver]', e.message)).finally(() => ((fresh = true), count()));
    };
    app.carry = async (target, mode = app.settings.carryMode, askBrief = app.settings.askBrief) => {
      if (app.busy) return;
      app.busy = true;
      autoTriedAt = Date.now();
      meter.update();
      const status = CO.ui.toast('Reading this chat…', 0);
      try {
        const composer = CO.dom.composer(platform);
        const draft = CO.dom.read(composer);
        const id = app.chatId();
        const conv = await platform.conversation(id, { complete: true });
        const before = await loadHistory(id);
        const all = CO.cleanMessages(conv.messages, before.archive);
        if (!all.length) return CO.ui.toast('This chat has no messages to carry forward yet.');
        const messages = mode === 'complete' ? all : [...before.carried, ...all.slice(before.archive.length)];
        if (mode === 'compacted' && CO.compactionAt(messages) < 0) {
          mode = 'lean';
          CO.ui.toast('This chat has no compacted notes, so Lean is used instead.');
        }

        let brief = '';
        let since = null;
        if (askBrief && composer && !CO.dom.generating(platform)) {
          status.textContent = `Asking ${platform.name} to write the handoff notes. Keep this tab open…`;
          const share = CO.mode(mode).share;
          const cap = mode === 'lean' ? app.settings.leanTokens : Infinity;
          const startsAt = share > 0 && share < 1 ? (CO.split(messages, share, cap).recent[0]?.text || '').replace(/\s+/g, ' ').slice(0, 80) : '';
          status.remove();
          const notes = await askNotes(composer, CO.briefPrompt({ share, startsAt }), draft, id);
          if (notes === null) {
            await restoreDraft(draft);
            return CO.ui.toast('Cancelled. Nothing was moved.');
          }
          brief = notes;
        }
        if (!brief && id) {
          const saved = await store.get(notesKey(id), null);
          const own = all.slice(before.archive.length);
          const at = CO.checkpointIndex(own, saved);
          if (at >= 0) {
            brief = saved.brief;
            since = messages.length - own.length + at;
            CO.ui.toast('Using the notes you saved earlier.');
          }
        }
        if (!brief && askBrief) CO.ui.toast('No notes came back. Sending the chat with a basic summary instead.');
        const targetWindow = CO.contextWindow(target, '', app.settings.windows[target], app.planOf(target));
        const seed = CO.buildSeed({ title: conv.title, from: platform.id, mode, messages, brief, since, priorSummary: before.summary, draft, targetWindow, leanTokens: app.settings.leanTokens });
        const token = CO.uid();
        const history = { archive: all, carried: seed.carried, summary: seed.summary };
        await store.set(`pending:${token}`, { target, seed, history, partial: seed.carried.length < all.length, title: conv.title, created: Date.now() });
        const url = `${CO.PLATFORMS[target].newChat}#carryover=${token}`;
        const opened = await chrome.runtime.sendMessage({ type: 'open', url }).catch(() => null);
        if (!opened?.ok && !window.open(url, '_blank')) {
          CO.ui.modal('Your handoff is ready', h('p', {}, 'The browser did not open the new tab by itself.'),
            h('button', { class: 'primary big', onclick: () => window.open(url, '_blank') }, `Open ${CO.PLATFORMS[target].name}`));
        }
        await restoreDraft(draft);
        CO.ui.toast(`Opened ${CO.PLATFORMS[target].name} in a new tab.${seed.omitted ? ` ${seed.omitted} messages did not fit and were left out.` : ''}`, 7000);
      } catch (e) {
        console.error('[CarryOver]', e);
        CO.ui.toast(`Could not carry this chat forward: ${e.message}`, 8000);
      } finally {
        app.busy = false;
        meter.update();
      }
    };

    app.receive = async (token) => {
      if (!token) return;
      const key = `pending:${token}`;
      const pending = await store.get(key);
      if (!pending || pending.target !== platform.id || Date.now() - pending.created > PENDING_TTL) return;
      await store.remove(key);
      history.replaceState(null, '', location.pathname + location.search);
      const { seed } = pending;
      const status = CO.ui.toast('Bringing your conversation over…', 0);
      const composer = await CO.waitFor(() => CO.dom.composer(platform), 25000);
      const fallback = () => CO.ui.copyBox('Your handoff is ready', 'It could not be placed in the message box. Copy it and paste it there.', seed.inlineText, seed.file);
      if (!composer) return status.remove(), fallback();
      await CO.sleep(800);

      let text = seed.text;
      if (seed.file && !(await CO.dom.attach(platform, seed.file.name, seed.file.content))) text = seed.inlineText;
      status.remove();
      if (!(await CO.dom.write(CO.dom.composer(platform), text))) return fallback();

      app.arriving = { history: pending.history, until: Date.now() + 30 * 60 * 1000 };
      if (app.settings.autoSend && (await CO.dom.send(platform))) CO.ui.toast('Conversation carried over.');
      else CO.ui.toast(`Ready in the message box. Press send to continue.${pending.partial ? ' If the AI misses a detail, use "Attach full history" under This chat.' : ''}`, 9000);
    };

    const claimHistory = async (id) => {
      if (!app.arriving || !id || Date.now() > app.arriving.until) return;
      const sent = platform.dom().some((m) => m.role === 'user' && m.text.includes(CO.SEED_TAG));
      if (!sent || (await store.get(historyKey(id), null))) return;
      await store.set(historyKey(id), app.arriving.history);
      app.arriving = null;
    };

    app.insertPrompt = async (template) => {
      const composer = CO.dom.composer(platform);
      const text = composer && (await CO.fillBlanks(template));
      if (text == null) return;
      const existing = CO.dom.read(composer).trim();
      if (!(await CO.dom.write(composer, existing ? `${existing}\n\n${text}` : text))) CO.ui.copyBox('Prompt', 'Copy and paste it into the message box.', text);
    };

    app.runChain = async (chain) => {
      if (app.busy || app.chaining) return CO.ui.toast('Wait for the current task to finish.');
      const steps = [];
      for (const raw of chain.text.split(/^\s*---\s*$/m).map((s) => s.trim()).filter(Boolean)) {
        const filled = await CO.fillBlanks(raw);
        if (filled == null) return;
        steps.push(filled);
      }
      let stopped = false;
      app.chaining = true;
      const label = h('span', {}, '');
      const control = {};
      const bar = h('div', { class: 'reminder card chain', role: 'status' },
        h('div', { class: 'row' }, label, h('button', { onclick: () => ((stopped = control.cancelled = true), bar.remove()) }, 'Stop chain')));
      CO.ui.root().append(bar);
      try {
      for (let i = 0; i < steps.length && !stopped; i++) {
        label.textContent = `Running "${chain.title}": step ${i + 1} of ${steps.length}`;
        const composer = await CO.waitFor(() => CO.dom.composer(platform), 10000);
        const before = CO.dom.replyMark(platform);
        if (!composer || !(await CO.dom.write(composer, steps[i])) || !(await CO.dom.send(platform))) return CO.ui.toast(`Chain stopped at step ${i + 1}: could not send.`);
        if (i < steps.length - 1 && (await CO.dom.waitForReply(platform, before, { timeout: 10 * 60000, stall: 120000, control })) == null && !stopped) return CO.ui.toast(`Chain stopped at step ${i + 1}: no reply.`);
      }
      if (!stopped) CO.ui.toast('Chain finished.');
      } finally {
        bar.remove();
        app.chaining = false;
      }
    };

    let indexing = false;
    app.index = async (manual = false) => {
      if (indexing) return;
      if (!manual && !app.settings.autoIndex) return;
      const lastRun = await store.get(`indexed:${platform.id}`, 0);
      if (!manual && Date.now() - lastRun < 30 * 60 * 1000) return;
      indexing = true;
      try {
        if (platform.listDom) {
          for (const c of platform.listDom()) await store.putChat({ platform: platform.id, ...c });
        } else if (platform.list) {
          const stale = [];
          for (let offset = 0, token, more = true; more && offset < app.settings.indexLimit; ) {
            const page = await platform.list(offset, token);
            for (const c of page.items.slice(0, app.settings.indexLimit - offset)) {
              const old = await store.getChat(platform.id, c.id);
              if (!old?.messages || (c.updated || 0) > (old.fetched || 0)) stale.push(c);
              await store.putChat({ platform: platform.id, ...c });
            }
            offset += page.items.length || 50;
            ({ more, token } = page);
          }
          for (let i = 0; i < stale.length; i++) {
            if (manual) CO.ui.toast(`Indexing ${i + 1} of ${stale.length}…`, 0);
            try {
              const { messages, model } = await platform.load(stale[i].id);
              await store.putChat({ platform: platform.id, ...stale[i], messages, model, fetched: Date.now() });
            } catch (e) {
              if ([401, 403, 429].includes(e.status)) throw e;
              console.warn('[CarryOver] skipped a chat that could not be read:', e.message);
            }
            await CO.sleep(1500);
          }
        }
        await store.set(`indexed:${platform.id}`, Date.now());
        if (manual) CO.ui.toast('Indexing finished.');
      } catch (e) {
        console.warn('[CarryOver] indexing paused:', e.message);
        if (manual) CO.ui.toast(e.status === 429 ? `${platform.name} asked us to slow down. Try again later.` : `Indexing stopped: ${e.message}`);
        await store.set(`indexed:${platform.id}`, Date.now());
      } finally {
        indexing = false;
      }
    };

    app.panel = CO.createPanel({ platform, app });
    const meter = CO.createMeter(app);
    const inline = CO.createInline(app);
    app.beep = inline.beep;

    platform.plan?.()
      .then(async (plan) => {
        if (!plan) return;
        detected = plan;
        if (app.settings.seenPlans[platform.id] !== plan) {
          await store.saveSettings({ seenPlans: { ...app.settings.seenPlans, [platform.id]: plan } });
          await app.reloadSettings();
        }
        meter.replyFinished();
      })
      .catch((e) => console.warn('[CarryOver] plan not detected:', e.message));

    app.command = (name) => {
      if (name === 'open-panel') app.panel.toggle();
      if (name === 'find-in-chat') app.panel.open('chat');
      if (name === 'carry-forward') app.carryDialog();
    };

    let autoTriedAt = 0;
    let url = '';
    let wasGenerating = false;
    let turns = 0;
    let refreshedAt = 0;
    app.tick = async () => {
      CO.ui.root();
      if (location.href !== url) {
        url = location.href;
        app.current = null;
        app.notes = null;
        meter.close();
        refreshedAt = 0;
      }
      const generating = CO.dom.generating(platform);
      const count = platform.dom.count();
      const finished = wasGenerating && !generating;
      if (generating && !wasGenerating && url) await logSend();
      if (finished) inline.replyFinished();
      const age = Date.now() - refreshedAt;
      if (!generating && (finished || !refreshedAt || (count !== turns && age > 3000) || (!app.current?.messages.length && count && age > 5000))) {
        refreshedAt = Date.now();
        turns = count;
        await app.refresh().catch((e) => console.warn('[CarryOver]', e.message));
      }
      wasGenerating = generating;
      await claimHistory(app.chatId());
      CO.ui.theme();
      if (finished) meter.replyFinished();
      meter.update();
      inline.update();
      if (finished && app.settings.autoNotes && !app.busy && !app.chaining && meter.notesDue() && Date.now() - autoTriedAt > 10 * 60000) {
        autoTriedAt = Date.now();
        app.saveNotes({ auto: true });
      }
    };

    return app;
  };

  const platform = typeof chrome !== 'undefined' && globalThis.location && CO.platformFor(location.hostname);
  if (platform) {
    const token = location.hash.match(/carryover=([a-z0-9]+)/)?.[1];
    CO.createApp(platform).then((app) => {
      chrome.runtime.onMessage.addListener((msg) => msg?.type === 'command' && app.command(msg.name));
      let ticking = false;
      const timer = setInterval(async () => {
        if (!CO.ui.alive()) {
          clearInterval(timer);
          app.settings.quickInsert = false;
          return CO.ui.lost();
        }
        if (document.hidden || ticking) return;
        ticking = true;
        await app
          .tick()
          .catch((e) => CO.ui.alive() && console.warn('[CarryOver]', e.message))
          .finally(() => (ticking = false));
      }, 1200);
      app.receive(token);
      CO.store.all().then((all) => CO.store.remove(Object.keys(all).filter((k) => k.startsWith('pending:') && Date.now() - all[k].created > PENDING_TTL)));
      setTimeout(() => app.index(), 8000);
    });
  }
})((globalThis.CO = globalThis.CO || {}));
