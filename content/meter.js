(function (CO) {
  CO.createMeter = (app) => {
    const { h } = CO.ui;
    const { platform } = app;
    const others = Object.entries(CO.PLATFORMS).filter(([id]) => id !== platform.id);
    let open = false;
    let signature = '';
    let hudSignature = '';
    let usage = [];
    let usageAt = 0;
    let state = null;
    let reminder = null;
    let remindedAt = 0;
    let remindedFor = '';
    let minimized = false;
    let position = null;
    let nudged = '';

    const card = h('div', { class: 'meter-card card', role: 'dialog', 'aria-label': 'Context details', hidden: true });
    const hud = h('div', { class: 'hud card', role: 'region', 'aria-label': 'AI usage and chat context', hidden: true });
    const ring = h('span', { class: 'ring' }, h('b', {}, '0%'));
    const pill = h('button', { class: 'pill', hidden: true, onclick: () => setMinimized(false) }, ring, h('span', { class: 'sub' }, 'Context'));
    const fab = h('button', { class: 'fab', title: 'CarryOver toolbox (Alt+Shift+O)', 'aria-label': 'Open CarryOver', onclick: () => app.panel.toggle() }, '⇄');
    const dock = h('div', { class: 'dock' }, card, hud, pill, fab);

    const place = () => {
      const box = dock.getBoundingClientRect();
      if (!box.height) return;
      const clamp = (v, max) => Math.max(8, Math.min(v, Math.max(8, max)));
      const right = clamp(position?.right ?? 24, innerWidth - box.width - 8);
      const bottom = clamp(position?.bottom ?? 96, innerHeight - box.height - 8);
      dock.style.right = `${right}px`;
      dock.style.bottom = `${bottom}px`;
    };
    const drag = (e) => {
      if (e.target.closest('button')) return;
      e.preventDefault();
      const box = dock.getBoundingClientRect();
      const start = { x: e.clientX, y: e.clientY, right: innerWidth - box.right, bottom: innerHeight - box.bottom };
      const move = (ev) => {
        position = { right: start.right - (ev.clientX - start.x), bottom: start.bottom - (ev.clientY - start.y) };
        place();
      };
      const up = () => {
        removeEventListener('pointermove', move);
        removeEventListener('pointerup', up);
        if (position) CO.store.set('barPos', position);
      };
      addEventListener('pointermove', move);
      addEventListener('pointerup', up);
    };
    CO.store.get('barPos', null).then((p) => (position = p));
    CO.store.get('barMin', false).then((v) => (minimized = v));

    function setMinimized(v) {
      minimized = v;
      CO.store.set('barMin', v);
      if (v) setOpen(false);
      update();
    }
    function setOpen(v) {
      open = v;
      signature = '';
      update();
    }

    const resetIn = (ts) => {
      const min = Math.round((ts - Date.now()) / 60000);
      if (!ts || min <= 0) return '';
      return min >= 2880 ? `resets in ${Math.round(min / 1440)}d` : min >= 60 ? `resets in ${Math.floor(min / 60)}h ${min % 60}m` : `resets in ${min}m`;
    };
    const level = (percent) => (percent >= 90 ? 'crit' : percent >= 70 ? 'warn' : '');
    const bar = (percent, tier, marks = [], extra = '') =>
      h('div', { class: `bar ${extra}` }, h('i', { class: tier, style: `width:${Math.min(100, percent)}%` }),
        marks.map(([at, kind]) => h('i', { class: `mark ${kind}`, style: `position:absolute;left:${Math.min(99, at)}%` })));
    const chatBar = (s) =>
      s.over
        ? bar(100, 'crit', [], 'glow')
        : bar(s.percent, s.tier === 'ok' ? '' : s.tier, [[(s.warnAt / s.total) * 100, 'warn'], [(s.limit / s.total) * 100, 'crit']]);

    const refreshUsage = (force) => {
      if (!force && Date.now() - usageAt < 60000) return;
      usageAt = Date.now();
      app.usage().then((rows) => (usage = rows)).catch(() => (usage = []));
    };

    const moveButtons = () => [
      h('button', { class: 'primary', disabled: app.busy, onclick: () => (hideReminder(), app.carryDialog(platform.id)) }, app.busy ? 'Working…' : 'Move to new chat'),
      h('button', { disabled: app.busy, onclick: () => (hideReminder(), app.carryDialog(others[0][0])) }, 'Another AI'),
    ];

    const notesDue = () =>
      !!app.chatId() &&
      CO.notesDue({
        state,
        usagePercent: app.usageMax,
        newMessages: app.notes ? app.notes.newer : null,
        contextAt: app.settings.notesAtContext,
        usageAt: app.settings.notesAtUsage,
      });
    const notesButton = () =>
      h('button', { disabled: app.busy, title: 'Asks this AI for handoff notes now, while it still can', onclick: () => (hideReminder(), app.saveNotes()) }, app.notes ? 'Update notes' : 'Save notes now');

    function drawHud(s) {
      const due = notesDue();
      const plan = app.plan();
      const key = JSON.stringify([plan, app.settings.plans[platform.id], app.detectedPlan(), s, usage, app.busy, app.notes, due, usage.map((u) => resetIn(u.resets))]);
      if (key === hudSignature) return;
      hudSignature = key;
      const chosen = app.settings.plans[platform.id] || 'auto';
      const name = (p) => (p === 'free' ? 'Free' : 'Paid');
      const found = app.detectedPlan();
      const note = chosen !== 'auto' ? 'set by you' : found ? `detected: ${name(found)}` : `can't tell, using ${name(plan)}`;
      const options = ['auto', 'free', 'paid'];
      hud.replaceChildren(
        h('div', { class: 'plan' },
          h('div', { class: 'seg', role: 'radiogroup', 'aria-label': `${platform.name} plan`, style: `--at:${options.indexOf(chosen)}` },
            options.map((id) => h('button', { role: 'radio', 'aria-checked': String(id === chosen), onclick: () => app.setPlan(id) }, id === 'auto' ? 'Auto' : name(id)))),
          h('span', { class: 'sub' }, note)),
        h('div', { class: 'row grip', onpointerdown: drag, title: 'Drag to move' },
          h('b', { class: 'grow ellipsis' }, `${platform.name} usage`),
          h('button', { class: 'icon', 'aria-label': 'Minimize', title: 'Minimize', onclick: () => setMinimized(true) }, '–')),
        h('section', {},
          ...(usage.length
            ? usage.map((u) =>
                h('div', {},
                  h('div', { class: 'row sub', style: 'flex-wrap:nowrap' }, h('span', { class: 'grow ellipsis' }, `${u.label}${u.resets && resetIn(u.resets) ? `, ${resetIn(u.resets)}` : ''}`), h('span', {}, u.text || `${u.percent}% used`)),
                  u.percent != null ? bar(u.percent, level(u.percent)) : ''))
            : [h('div', { class: 'sub' }, 'Usage is not available right now.')]),
          usage.some((u) => u.estimate) ? h('div', { class: 'sub' }, 'Estimate from messages counted here') : ''),
        h('button', { class: 'context', 'aria-expanded': String(open), title: 'Show details', onclick: () => setOpen(!open) },
          h('div', { class: 'row', style: 'flex-wrap:nowrap' }, h('b', { class: 'grow' }, 'This chat'), h('b', {}, s ? `${s.percent}%` : '–')),
          s ? chatBar(s) : bar(0, ''),
          h('div', { class: 'sub' }, !s ? 'New chat, nothing used yet'
            : s.compacted ? 'This chat has already been compacted'
            : s.over ? `Past your limit of ${CO.fmtTokens(s.limit)} tokens`
            : `${CO.fmtTokens(s.used)} of ${CO.fmtTokens(s.total)} tokens${s.messagesLeft == null ? '' : ` · ~${s.messagesLeft} messages before limit`}`)),
        h('div', { class: 'move' },
          h('button', { class: 'primary', disabled: app.busy, title: 'Continue in a new chat or another AI', onclick: () => (hideReminder(), app.carryDialog(platform.id)) }, app.busy ? 'Working…' : '⇄ Carry forward'),
          h('button', { class: 'outline', title: 'Save this chat as a file', onclick: () => app.panel.exportCurrent() }, '⤓ Export')),
        due ? h('div', { class: 'move' }, notesButton(), h('span', { class: 'sub' }, 'before you hit a limit')) : ''
      );
    }

    function drawCard(s) {
      const model = app.model();
      const override = app.settings.windows[platform.id] || 0;
      const next = JSON.stringify([s, model, override, app.busy, app.notes, app.autoWindow()]);
      if (next === signature) return;
      signature = next;
      const conv = app.current;

      const windows = h('select', { 'aria-label': 'Context window size', onchange: async () => {
        await CO.store.saveSettings({ windows: { ...app.settings.windows, [platform.id]: +windows.value } });
        await app.reloadSettings();
      } }, h('option', { value: '0' }, `Auto (${CO.fmtTokens(app.autoWindow())})`), CO.WINDOW_CHOICES.map((n) => h('option', { value: String(n) }, CO.fmtTokens(n))));
      windows.value = String(override);
      const hasFiles = conv.messages.some((m) => m.attachments?.some((a) => !a.text));

      card.replaceChildren(
        h('div', { class: 'row' }, h('b', { class: 'grow' }, 'Context'), h('button', { class: 'icon', 'aria-label': 'Close', onclick: () => setOpen(false) }, '✕')),
        h('div', {}, `${CO.fmtTokens(s.used)} of ${CO.fmtTokens(s.total)} tokens (estimate)`),
        h('div', { class: 'sub' }, `Move-now limit: ${CO.fmtTokens(s.limit)} tokens`),
        h('div', { class: 'sub', style: 'margin-top:6px' }, `Model: ${model || 'unknown'}. Web pages and hidden instructions the site reads are not counted.${conv.source === 'page' ? ' Counted from what is loaded on screen.' : ''}${hasFiles ? ' Some uploaded files are not counted.' : ''}`),
        h('label', { class: 'row sub', style: 'margin-top:6px' }, 'Window size', windows),
        h('div', { class: 'row', style: 'margin-top:6px' }, h('button', { onclick: () => app.panel.open('settings') }, 'Change limit and reminders'), app.chatId() ? notesButton() : null),
        h('div', { class: 'sub' }, app.notes ? `Notes saved, ${app.notes.newer} messages since.` : 'No notes saved for this chat.'),
        h('div', { class: 'sep' },
          h('b', {}, 'Continue in a fresh chat'),
          h('div', { class: 'sub' }, 'Moves the whole conversation over. This chat is not deleted.'),
          h('div', { class: 'row', style: 'margin-top:8px' }, h('button', { class: 'primary', disabled: app.busy, onclick: () => app.carryDialog(platform.id) }, app.busy ? 'Working…' : 'Carry forward'))),
        h('div', { class: 'sep' },
          h('div', { class: 'sub' }, 'Or continue on another platform'),
          h('div', { class: 'row', style: 'margin-top:6px' }, others.map(([id, p]) => h('button', { disabled: app.busy, onclick: () => app.carryDialog(id) }, p.name))))
      );
    }

    function hideReminder() {
      reminder?.remove();
      reminder = null;
    }
    function remind(s) {
      hideReminder();
      remindedAt = Date.now();
      reminder = h('div', { class: 'reminder card glow', role: 'alert' },
        h('b', {}, s.compacted ? 'This chat has been compacted' : `Move now: ${CO.fmtTokens(s.used)} tokens used, past your limit of ${CO.fmtTokens(s.limit)}`),
        h('div', { class: 'sub' }, s.compacted
          ? 'The AI now works from a summary of earlier messages. Carrying forward still sends the history shown in this chat.'
          : 'Move before the site starts compacting or forgetting earlier messages.'),
        h('div', { class: 'row', style: 'margin-top:8px' }, moveButtons(), h('button', { class: 'icon', onclick: hideReminder }, 'Remind me later')));
      CO.ui.root().append(reminder);
      if (app.settings.alertSound) app.beep();
    }
    function checkReminder(s) {
      if (app.busy) remindedAt = Date.now();
      if (!s?.over || app.busy) return hideReminder();
      const chat = app.chatId() || location.pathname;
      const due = remindedFor !== chat || Date.now() - remindedAt >= app.settings.remindMinutes * 60000;
      remindedFor = chat;
      if (due && !CO.ui.root().querySelector('.overlay')) remind(s);
      else if (due) remindedFor = '';
    }

    function update() {
      if (!dock.isConnected) CO.ui.root().append(dock);
      state = app.current?.messages.length ? app.state() : null;
      checkReminder(state);

      const on = app.settings.meter;
      hud.hidden = !on || minimized;
      pill.hidden = !on || !minimized;
      card.hidden = !on || minimized || !open || !state;
      if (on || app.settings.autoNotes) refreshUsage(false);
      const highest = (rows) => rows.reduce((max, u) => (u.percent != null ? Math.max(max, u.percent) : max), 0);
      app.usageMax = highest(usage);
      app.usageReported = highest(usage.filter((u) => !u.estimate));
      if (notesDue() && nudged !== app.chatId() && !app.busy) {
        nudged = app.chatId();
        if (!app.settings.autoNotes) CO.ui.toast('Good time to save handoff notes, while this AI can still write them.', 7000);
      }

      const glow = !!state?.over;
      hud.classList.toggle('glow', glow);
      pill.classList.toggle('glow', glow);

      ring.className = `ring ${state?.tier || 'ok'}`;
      ring.style.setProperty('--deg', `${(state?.percent || 0) * 3.6}deg`);
      ring.firstChild.textContent = state ? `${state.percent}%` : '–';

      if (!hud.hidden) drawHud(state);
      if (!card.hidden) drawCard(state);
      place();
    }

    return {
      update,
      notesDue,
      close: () => (hideReminder(), setOpen(false)),
      replyFinished: () => {
        remindedAt = 0;
        refreshUsage(true);
      },
    };
  };
})((globalThis.CO = globalThis.CO || {}));
