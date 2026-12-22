(function (CO) {
  CO.fillBlanks = async (text) => {
    const names = [...new Set([...text.matchAll(/\{\{\s*([^{}]+?)\s*\}\}/g)].map((m) => m[1]))];
    if (!names.length) return text;
    const values = await CO.ui.form('Fill in the blanks', names.map((n) => ({ name: n, label: n })), 'Insert');
    return values && text.replace(/\{\{\s*([^{}]+?)\s*\}\}/g, (_, n) => values[n]);
  };

  CO.createInline = (app) => {
    const { h } = CO.ui;
    const { platform } = app;
    let counterAt = null;
    CO.store.get('counterPos', null).then((p) => (counterAt = p));
    const placeCounter = () => {
      const clamp = (v, max) => Math.max(4, Math.min(v, Math.max(4, max)));
      if (counterAt) {
        counter.style.left = `${clamp(counterAt.left, innerWidth - counter.offsetWidth - 4)}px`;
        counter.style.top = `${clamp(counterAt.top, innerHeight - counter.offsetHeight - 4)}px`;
        counter.style.right = 'auto';
        return;
      }
      const el = CO.dom.composer(platform);
      if (!el) return;
      const rect = el.getBoundingClientRect();
      counter.style.left = 'auto';
      counter.style.right = `${Math.max(8, innerWidth - rect.right)}px`;
      counter.style.top = `${Math.max(0, rect.top - 34)}px`;
    };
    const dragCounter = (e) => {
      e.preventDefault();
      const box = counter.getBoundingClientRect();
      const dx = e.clientX - box.left;
      const dy = e.clientY - box.top;
      let moved = false;
      const move = (ev) => {
        moved = true;
        counterAt = { left: ev.clientX - dx, top: ev.clientY - dy };
        placeCounter();
      };
      const up = () => {
        removeEventListener('pointermove', move);
        removeEventListener('pointerup', up);
        if (moved) CO.store.set('counterPos', counterAt);
      };
      addEventListener('pointermove', move);
      addEventListener('pointerup', up);
    };
    const resetCounter = () => ((counterAt = null), CO.store.remove('counterPos'), placeCounter());
    const counter = h('div', { class: 'counter', hidden: true, title: 'Drag to move. Double-click to put it back.', onpointerdown: dragCounter, ondblclick: resetCounter });
    let menu = null;
    let items = [];
    let index = 0;

    const closeMenu = () => (menu?.remove(), (menu = null), (items = []));

    const choose = async (item) => {
      const el = CO.dom.composer(platform);
      const typed = CO.dom.read(el);
      const at = typed.lastIndexOf(item.trigger.trimEnd());
      const before = at < 0 ? typed : typed.slice(0, at);
      closeMenu();
      const insert = await item.build();
      if (insert == null) return;
      await CO.dom.write(el, before + insert);
    };

    const paint = () => {
      [...menu.children].forEach((c, i) => c.setAttribute('aria-selected', String(i === index)));
      menu.children[index]?.scrollIntoView({ block: 'nearest' });
    };

    const showMenu = (el, list) => {
      closeMenu();
      if (!list.length) return;
      items = list;
      index = 0;
      const rect = el.getBoundingClientRect();
      menu = h('div', { class: 'menu card', role: 'listbox', style: `left:${Math.max(8, rect.left)}px;bottom:${innerHeight - rect.top + 8}px` },
        list.map((item) => h('button', { role: 'option', onmousedown: (e) => (e.preventDefault(), choose(item)) }, h('div', { class: 'ellipsis' }, item.title), h('div', { class: 'sub ellipsis' }, item.detail))));
      CO.ui.root().append(menu);
      paint();
    };

    const suggest = async (el) => {
      const text = CO.dom.read(el);
      const prompt = text.match(/(?:^|\s)(\/\/([^\n/]{0,40}))$/);
      const mention = text.match(/(?:^|\s)(@@([^\n@]{0,40}))$/);
      if (prompt) {
        const { prompts } = await CO.store.library();
        const q = prompt[2].toLowerCase();
        showMenu(el, prompts.filter((p) => p.title.toLowerCase().includes(q)).map((p) => ({ title: p.title, detail: p.text, trigger: prompt[1], build: () => CO.fillBlanks(p.text) })));
      } else if (mention) {
        const chats = await CO.store.chats();
        const found = CO.search(chats, mention[2], { titlesOnly: true }).filter((r) => r.chat.id !== app.chatId()).slice(0, 8);
        showMenu(el, found.map(({ chat }) => ({
          title: chat.title,
          detail: `${CO.PLATFORMS[chat.platform].name}${chat.messages ? ` · ${chat.messages.length} messages` : ''}`,
          trigger: mention[1],
          build: async () => {
            let full = chat;
            if (!full.messages?.length && chat.platform === platform.id && platform.load) full = { ...chat, ...(await platform.load(chat.id).catch(() => ({}))) };
            if (!full.messages?.length) return CO.ui.toast('That chat is not indexed yet. Open it once first.'), null;
            const { text } = CO.transcript(CO.cleanMessages(full.messages), 8000);
            return `\n\n=== FOR REFERENCE: my earlier chat "${chat.title}" (${CO.PLATFORMS[chat.platform].name}) ===\n${text}\n=== END OF REFERENCE ===\n\n`;
          },
        })));
      } else closeMenu();
    };

    document.addEventListener('input', (e) => {
      const el = CO.dom.composer(platform);
      if (app.settings.quickInsert && el && el.contains(e.target)) suggest(el);
    }, true);

    window.addEventListener('keydown', (e) => {
      if (!menu?.isConnected) return;
      const handled = { ArrowDown: 1, ArrowUp: -1, Enter: 0, Tab: 0, Escape: 0 };
      if (!(e.key in handled)) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      if (e.key === 'Escape') return closeMenu();
      if (handled[e.key]) (index = (index + handled[e.key] + items.length) % items.length), paint();
      else choose(items[index]);
    }, true);

    let audio = null;
    const beep = () => {
      audio ||= new AudioContext();
      audio.resume();
      [660, 880].forEach((freq, i) => {
        const osc = audio.createOscillator();
        const gain = audio.createGain();
        const t = audio.currentTime + i * 0.14;
        osc.frequency.value = freq;
        gain.gain.setValueAtTime(0.12, t);
        gain.gain.exponentialRampToValueAtTime(0.001, t + 0.2);
        osc.connect(gain).connect(audio.destination);
        osc.start(t);
        osc.stop(t + 0.2);
      });
    };

    let rtlStyle = null;
    const update = () => {
      const el = CO.dom.composer(platform);
      const text = app.settings.counter ? CO.dom.read(el).trim() : '';
      if (!counter.isConnected) CO.ui.root().append(counter);
      counter.hidden = !text;
      if (text) {
        counter.textContent = `${text.split(/\s+/).length} words · ${text.length} chars · ~${CO.estimateTokens(text)} tokens`;
        placeCounter();
      }
      if (app.settings.rtl && !rtlStyle) {
        rtlStyle = h('style', {}, 'main p, main li, main h1, main h2, main h3, [contenteditable="true"], textarea { direction: rtl; text-align: right } pre, code { direction: ltr; text-align: left }');
        document.head.append(rtlStyle);
      } else if (!app.settings.rtl && rtlStyle) (rtlStyle.remove(), (rtlStyle = null));
    };

    return { update, beep, replyFinished: () => app.settings.sound && beep() };
  };
})((globalThis.CO = globalThis.CO || {}));
