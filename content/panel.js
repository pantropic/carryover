(function (CO) {
  const COLORS = ['#6366f1', '#22c55e', '#f59e0b', '#ef4444', '#06b6d4', '#d946ef', '#6b7280'];

  CO.createPanel = ({ platform = null, app = null, full = false }) => {
    const { h } = CO.ui;
    const store = CO.store;
    let el = null;
    let tab = 'chats';
    let renderSeq = 0;
    const filter = { q: '', platform: 'all', role: 'all', since: 0, any: false, titlesOnly: false, folder: null, tag: null };
    const selected = new Set();

    const body = () => el.querySelector('.body');
    const keyOf = (c) => CO.chatKey(c.platform, c.id);
    const btn = (label, onclick, props = {}) => h('button', { onclick, ...props }, label);
    const select = (value, options, onchange, label) => {
      const s = h('select', { 'aria-label': label, onchange: () => onchange(s.value) }, options.map(([v, t]) => h('option', { value: v }, t)));
      s.value = value;
      return s;
    };
    const download = (f) => CO.dom.download(f.name, f.mime, f.body);

    const printPdf = (chats) => {
      const url = URL.createObjectURL(new Blob([CO.exportChats(chats, 'html').body], { type: 'text/html' }));
      const frame = h('iframe', { style: 'position:fixed;width:0;height:0;border:0', src: url });
      frame.onload = () => {
        try {
          frame.contentWindow.print();
        } catch {
          download(CO.exportChats(chats, 'html'));
          CO.ui.toast('Printing was blocked. Open the downloaded file and print it to PDF.');
        }
        setTimeout(() => (frame.remove(), URL.revokeObjectURL(url)), 60000);
      };
      document.body.append(frame);
    };

    const withMessages = async (chats) => {
      const out = [];
      for (const c of chats) {
        if (!c.messages?.length && platform && c.platform === platform.id && platform.load) {
          try {
            out.push(await store.putChat({ ...c, ...(await platform.load(c.id)), title: c.title }));
          } catch {
          }
        } else if (c.messages?.length) out.push(c);
      }
      return out;
    };

    const exportMenu = (chats) => {
      const run = async (format) => {
        modal.close();
        CO.ui.toast('Preparing export…', 0);
        const ready = await withMessages(chats);
        if (!ready.length) return CO.ui.toast('Nothing to export yet. Open those chats once, or run indexing.');
        if (format === 'pdf') printPdf(ready);
        else download(CO.exportChats(ready, format));
        CO.ui.toast(ready.length < chats.length ? `Exported ${ready.length} of ${chats.length}; the rest are not indexed yet.` : 'Exported');
      };
      const modal = CO.ui.modal(
        `Export ${chats.length} chat${chats.length > 1 ? 's' : ''}`,
        h('div', { class: 'sub' }, 'Pick a format. The file is saved to your computer.'),
        h('div', { class: 'tiles' }, [['md', 'Markdown', 'for notes and AI'], ['pdf', 'PDF', 'to print or share'], ['txt', 'Text', 'plain'], ['html', 'HTML', 'web page'], ['json', 'JSON', 'raw data']].map(([v, t, d]) =>
          h('button', { class: 'tile', onclick: () => run(v) }, h('span', {}, h('b', {}, t), h('small', {}, d)))))
      );
    };

    const exportCurrent = async () => {
      const conv = await app.conversation();
      if (!conv.messages.length) return CO.ui.toast('This chat has no messages to export yet.');
      exportMenu([{ ...conv, title: conv.title || 'Chat' }]);
    };

    async function chatsTab() {
      const lib = await store.library();
      const chats = await store.chats();
      const list = h('div', { class: 'body', style: 'padding:0;overflow:visible' });
      const bulk = h('div', { class: 'row' });

      const tree = (parent, depth) =>
        lib.folders
          .filter((f) => (f.parent || null) === parent)
          .flatMap((f) => [
            h(
              'div',
              { class: 'folder', style: `margin-inline-start:${depth * 16}px`, 'aria-current': String(filter.folder === f.id), tabindex: '0',
                onclick: () => ((filter.folder = filter.folder === f.id ? null : f.id), render()),
                onkeydown: (e) => e.key === 'Enter' && e.target.click() },
              h('span', { class: 'dot', style: `background:${f.color}` }),
              h('span', { class: 'grow ellipsis' }, f.name),
              h('span', { class: 'sub' }, String(Object.values(lib.filed).filter((id) => id === f.id).length)),
              btn('＋', (e) => (e.stopPropagation(), editFolder(null, f.id)), { class: 'icon', title: 'New subfolder' }),
              btn('✎', (e) => (e.stopPropagation(), editFolder(f)), { class: 'icon', title: 'Rename' }),
              btn('✕', async (e) => {
                e.stopPropagation();
                if (!(await CO.ui.confirm('Delete folder', `Delete "${f.name}" and its subfolders? The chats themselves stay.`, 'Delete'))) return;
                await store.deleteFolder(f.id);
                filter.folder = null;
                render();
              }, { class: 'icon', title: 'Delete folder' })
            ),
            ...tree(f.id, depth + 1),
          ]);

      const editFolder = async (folder, parent = null) => {
        const v = await CO.ui.form(folder ? 'Rename folder' : 'New folder', [{ name: 'name', label: 'Folder name', value: folder?.name }]);
        if (!v?.name.trim()) return;
        const folders = lib.folders;
        if (folder) folders.find((f) => f.id === folder.id).name = v.name.trim();
        else folders.push({ id: CO.uid(), name: v.name.trim(), parent, color: COLORS[folders.length % COLORS.length] });
        await store.set('folders', folders);
        render();
      };

      let shown = [];
      const drawList = () => {
        let results = CO.search(chats, filter.q, filter);
        if (filter.folder) results = results.filter((r) => lib.filed[keyOf(r.chat)] === filter.folder);
        else if ((app?.settings.hideFiled) && !filter.q) results = results.filter((r) => !lib.filed[keyOf(r.chat)]);
        if (filter.tag) results = results.filter((r) => lib.tags[keyOf(r.chat)]?.includes(filter.tag));
        const pinned = (r) => lib.pins.includes(keyOf(r.chat));
        results.sort((a, b) => pinned(b) - pinned(a));
        shown = results.slice(0, 100).map((r) => r.chat);

        list.replaceChildren(
          h('div', { class: 'sub' }, `${results.length} chat${results.length === 1 ? '' : 's'}${results.length > 100 ? ' (first 100 shown)' : ''}`),
          ...results.slice(0, 100).map(({ chat: c, matches, snippet }) => {
            const key = keyOf(c);
            return h(
              'div',
              { class: 'item' },
              h(
                'div',
                { class: 'row', style: 'flex-wrap:nowrap' },
                h('input', { type: 'checkbox', 'aria-label': `Select ${c.title}`, checked: selected.has(key), onchange: (e) => (e.target.checked ? selected.add(key) : selected.delete(key), drawBulk()) }),
                h('a', { class: 'grow ellipsis', href: CO.PLATFORMS[c.platform].url(c.id), target: full ? '_blank' : '_self' }, c.title || 'Untitled'),
                btn(lib.pins.includes(key) ? '★' : '☆', async () => {
                  lib.pins = lib.pins.includes(key) ? lib.pins.filter((k) => k !== key) : [...lib.pins, key];
                  await store.set('pins', lib.pins);
                  drawList();
                }, { class: 'icon', title: 'Pin' })
              ),
              snippet && h('div', { class: 'sub' }, snippet),
              h(
                'div',
                { class: 'row sub' },
                h('span', { class: 'tag' }, CO.PLATFORMS[c.platform].name),
                c.updated ? h('span', {}, new Date(c.updated).toLocaleDateString()) : null,
                matches ? h('span', {}, `${matches} matching`) : null,
                lib.filed[key] ? h('span', { class: 'tag' }, lib.folders.find((f) => f.id === lib.filed[key])?.name || '') : null,
                (lib.tags[key] || []).map((t) => btn(`#${t}`, () => ((filter.tag = filter.tag === t ? null : t), render()), { class: 'tag' }))
              )
            );
          }),
          results.length ? '' : h('p', { class: 'sub' }, chats.length ? 'No matches.' : 'No chats indexed yet. Open an AI site and chats appear here.')
        );
        drawBulk();
      };

      const picked = () => chats.filter((c) => selected.has(keyOf(c)));
      const drawBulk = () => {
        const here = platform ? picked().filter((c) => c.platform === platform.id) : [];
        bulk.replaceChildren(
          btn('Select all', () => (shown.forEach((c) => selected.add(keyOf(c))), drawList())),
          ...(selected.size
            ? [
                btn('Clear', () => (selected.clear(), drawList())),
                select('', [['', `Move ${selected.size} to…`], ['__none', 'No folder'], ...lib.folders.map((f) => [f.id, f.name])], async (v) => {
                  if (!v) return;
                  for (const key of selected) v === '__none' ? delete lib.filed[key] : (lib.filed[key] = v);
                  await store.set('filed', lib.filed);
                  selected.clear();
                  render();
                }, 'Move selected to folder'),
                btn('Tag', async () => {
                  const v = await CO.ui.form('Add tag', [{ name: 'tag', label: 'Tag name (empty removes all tags)' }]);
                  if (!v) return;
                  const tag = v.tag.trim().replace(/^#/, '');
                  for (const key of selected) tag ? (lib.tags[key] = [...new Set([...(lib.tags[key] || []), tag])]) : delete lib.tags[key];
                  await store.set('tags', lib.tags);
                  render();
                }),
                btn('Export', () => exportMenu(picked())),
                here.length && platform.archive ? btn(`Archive ${here.length}`, () => bulkRemote(here, 'archive')) : null,
                here.length && platform.remove ? btn(`Delete ${here.length}`, () => bulkRemote(here, 'remove'), { class: 'danger' }) : null,
              ].filter(Boolean)
            : [])
        );
      };

      const bulkRemote = async (targets, action) => {
        const verb = action === 'remove' ? 'Delete' : 'Archive';
        const names = targets.slice(0, 5).map((c) => `"${c.title}"`).join(', ');
        const warning = action === 'remove' ? `This deletes them from your ${platform.name} account and cannot be undone.` : `They move to the ${platform.name} archive.`;
        if (!(await CO.ui.confirm(`${verb} ${targets.length} chat(s)`, `${names}${targets.length > 5 ? ' and more' : ''}. ${warning}`, verb))) return;
        const done = [];
        for (const c of targets) {
          CO.ui.toast(`${verb.replace(/e$/, '')}ing ${done.length + 1} of ${targets.length}…`, 0);
          try {
            await platform[action](c.id);
            done.push(keyOf(c));
          } catch (e) {
            console.warn('[CarryOver]', e);
            break;
          }
          await CO.sleep(500);
        }
        await store.forgetChats(done);
        done.forEach((k) => selected.delete(k));
        CO.ui.toast(`${verb}d ${done.length} of ${targets.length}`);
        render();
      };

      let timer = 0;
      const search = h('input', { class: 'grow', type: 'search', placeholder: 'Search all chats: words, "phrase", -exclude', value: filter.q,
        oninput: (e) => ((filter.q = e.target.value), clearTimeout(timer), (timer = setTimeout(drawList, 200))) });
      const check = (label, key) => h('label', { class: 'row sub', style: 'gap:4px' }, h('input', { type: 'checkbox', checked: filter[key], onchange: (e) => ((filter[key] = e.target.checked), drawList()) }), label);
      const days = (n) => [String(Date.now() - n * 864e5), `Past ${n} days`];

      body().append(
        h('div', { class: 'row' }, search),
        h(
          'div',
          { class: 'row' },
          select(filter.platform, [['all', 'All AIs'], ...Object.entries(CO.PLATFORMS).map(([k, p]) => [k, p.name])], (v) => ((filter.platform = v), drawList()), 'Platform'),
          select(filter.role, [['all', 'Everyone'], ['user', 'My messages'], ['assistant', 'AI replies']], (v) => ((filter.role = v), drawList()), 'Sender'),
          select(String(filter.since), [['0', 'Any time'], days(7), days(30), days(365)], (v) => ((filter.since = +v), drawList()), 'Date'),
          check('Any word', 'any'),
          check('Titles only', 'titlesOnly')
        ),
        h('div', { class: 'row' }, h('b', { class: 'grow' }, 'Folders'), filter.tag && btn(`#${filter.tag} ✕`, () => ((filter.tag = null), render())), btn('New folder', () => editFolder(null))),
        h('div', {}, tree(null, 0)),
        bulk,
        list,
        app ? h('div', { class: 'row' }, btn('Index chats now', () => app.index(true).then(render))) : ''
      );
      drawList();
    }

    async function chatTab() {
      const conv = await app.conversation();
      if (!conv.messages.length) return body().append(h('p', { class: 'sub' }, 'Open a conversation to find, bookmark and export its messages.'));
      const lib = await store.library();
      const archive = await app.fullHistory();
      const key = CO.chatKey(platform.id, conv.id);
      const list = h('div', { class: 'body', style: 'padding:0;overflow:visible' });
      const isMarked = (m) => lib.bookmarks.find((b) => b.key === key && b.text === m.text.slice(0, 200));
      let q = '';
      const draw = () => {
        const hits = conv.messages.filter((m) => m.text.toLowerCase().includes(q));
        list.replaceChildren(
          ...hits.map((m) => {
            const at = q ? Math.max(0, m.text.toLowerCase().indexOf(q) - 40) : 0;
            return h(
              'div',
              { class: 'item' },
              h('div', { class: 'row sub' }, h('b', { class: 'grow' }, m.role === 'user' ? 'You' : platform.name),
                btn(isMarked(m) ? '★' : '☆', async () => {
                  const mark = isMarked(m);
                  if (mark) lib.bookmarks = lib.bookmarks.filter((b) => b !== mark);
                  else {
                    const v = await CO.ui.form('Bookmark', [{ name: 'label', label: 'Label (optional)' }]);
                    if (!v) return;
                    lib.bookmarks.push({ key, platform: platform.id, id: conv.id, title: conv.title, text: m.text.slice(0, 200), label: v.label.trim(), time: Date.now() });
                  }
                  await store.set('bookmarks', lib.bookmarks);
                  draw();
                }, { class: 'icon', title: 'Bookmark' }),
                btn('Copy', () => navigator.clipboard.writeText(m.text).then(() => CO.ui.toast('Copied')), { class: 'icon' })),
              h('div', { style: 'cursor:pointer;overflow-wrap:anywhere', title: 'Jump to message', onclick: () => CO.dom.jumpTo(m.text.slice(0, 80)) || CO.ui.toast('Scroll up to load that part of the chat first') }, m.text.slice(at, at + 160))
            );
          })
        );
      };
      const search = h('input', { class: 'grow', type: 'search', id: 'co-find', placeholder: 'Find in this chat', oninput: (e) => ((q = e.target.value.toLowerCase()), draw()) });
      body().append(
        h('div', { class: 'row' }, search),
        h('div', { class: 'actions' },
          h('button', { class: 'action primary', onclick: () => app.carryDialog() }, h('b', {}, '⇄ Carry forward'), h('span', {}, 'Continue in a new chat or another AI')),
          h('button', { class: 'action outline', onclick: exportCurrent }, h('b', {}, '⤓ Export'), h('span', {}, 'Save this chat as a file'))),
        h('div', { class: 'row' },
          btn('Save notes', () => (close(), app.saveNotes())),
          archive.length ? btn('Attach full history', () => (close(), app.attachHistory())) : null),
        list
      );
      draw();
      search.focus();
    }

    async function bookmarksTab() {
      const { bookmarks } = await store.library();
      body().append(
        ...(bookmarks.length ? [] : [h('p', { class: 'sub' }, 'Star a message in "This chat" to save it here.')]),
        ...[...bookmarks].reverse().map((b) =>
          h('div', { class: 'item' },
            h('a', { href: CO.PLATFORMS[b.platform].url(b.id), target: full ? '_blank' : '_self' }, b.label || b.title),
            h('div', { class: 'sub' }, b.text),
            h('div', { class: 'row' },
              h('span', { class: 'tag grow' }, `${CO.PLATFORMS[b.platform].name} · ${b.title}`),
              platform && app.chatId() === b.id ? btn('Jump', () => CO.dom.jumpTo(b.text.slice(0, 80)), { class: 'icon' }) : null,
              btn('Remove', async () => (await store.set('bookmarks', bookmarks.filter((x) => x !== b)), render()), { class: 'icon danger' })))
        )
      );
    }

    async function promptsTab() {
      const { prompts, chains } = await store.library();

      const edit = async (kind, list, item) => {
        const isChain = kind === 'chains';
        const v = await CO.ui.form(`${item ? 'Edit' : 'New'} ${isChain ? 'chain' : 'prompt'}`, [
          { name: 'title', label: 'Name', value: item?.title },
          { name: 'text', label: isChain ? 'Steps, separated by a line containing only ---' : 'Prompt. Use {{name}} for blanks.', value: item?.text, multiline: true },
        ]);
        if (!v?.title.trim() || !v.text.trim()) return;
        if (item) Object.assign(item, v);
        else list.push({ id: CO.uid(), ...v });
        await store.set(kind, list);
        render();
      };

      const section = (title, kind, list, use) => [
        h('div', { class: 'row' }, h('b', { class: 'grow' }, title), btn('New', () => edit(kind, list))),
        ...list.map((p) =>
          h('div', { class: 'item' },
            h('div', { class: 'row' }, h('b', { class: 'grow ellipsis' }, p.title),
              app && btn(kind === 'chains' ? 'Run' : 'Insert', () => (close(), use(p)), { class: 'primary' }),
              btn('✎', () => edit(kind, list, p), { class: 'icon', title: 'Edit' }),
              btn('✕', async () => {
                if (await CO.ui.confirm('Delete', `Delete "${p.title}"?`, 'Delete')) await store.set(kind, list.filter((x) => x !== p)), render();
              }, { class: 'icon', title: 'Delete' })),
            h('div', { class: 'sub ellipsis' }, p.text))
        ),
      ];

      body().append(
        ...section('Prompts', 'prompts', prompts, (p) => app.insertPrompt(p.text)),
        ...section('Prompt chains', 'chains', chains, (c) => app.runChain(c)),
        h('p', { class: 'sub' }, 'In any message box, type // to insert a prompt and @@ to reference a past chat.')
      );
    }

    async function usageTab() {
      const s = CO.usageStats(await store.chats());
      const max = Math.max(1, ...s.days);
      const stat = (label, value) => h('div', { class: 'item', style: 'flex:1;min-width:110px' }, h('div', { class: 'sub' }, label), h('b', { style: 'font-size:18px' }, String(value)));
      body().append(
        h('div', { class: 'row' }, stat('Today', s.today), stat('7 days', s.week), stat('30 days', s.month)),
        h('div', { class: 'row' }, stat('Messages sent', s.sent), stat('Streak (days)', s.streak), stat('Chats', s.chats)),
        h('b', {}, 'Messages per day, last 30 days'),
        h('div', { class: 'spark' }, s.days.map((n) => h('i', { style: `height:${(n / max) * 100}%`, title: `${n} messages` }))),
        h('p', { class: 'sub' }, `You typed about ${CO.fmtTokens(Math.round(s.inChars / 3.8))} tokens and received about ${CO.fmtTokens(Math.round(s.outChars / 3.8))}.${s.busiestHour == null ? '' : ` Busiest hour: ${s.busiestHour}:00.`} Counted from indexed chats only.`)
      );
      if (platform?.planUsage) {
        const rows = await platform.planUsage().catch(() => []);
        body().append(...rows.map((r) => h('div', {}, h('div', { class: 'row' }, h('span', { class: 'grow' }, r.label), `${r.percent}% used`), h('div', { class: 'bar' }, h('i', { style: `width:${Math.min(100, r.percent)}%` })))));
      }
    }

    async function settingsTab() {
      const s = await store.settings();
      const toggle = (key, label) =>
        h('label', { class: 'row', style: 'flex-wrap:nowrap' },
          h('input', { type: 'checkbox', checked: s[key], onchange: async (e) => (await store.saveSettings({ [key]: e.target.checked }), app?.reloadSettings()) }),
          label);
      const file = h('input', { type: 'file', accept: '.json', 'aria-label': 'Restore backup file', onchange: async () => {
        try {
          await store.restore(JSON.parse(await file.files[0].text()));
          await app?.reloadSettings();
        CO.ui.toast('Backup restored');
          render();
        } catch (e) {
          CO.ui.toast(`Could not restore: ${e.message}`);
        }
      } });
      const number = (label, value, min, max, onsave) =>
        h('label', { class: 'row', style: 'flex-wrap:nowrap' }, h('span', { class: 'grow' }, label),
          h('input', { type: 'number', min: String(min), max: String(max), value: String(value), style: 'width:96px', 'aria-label': label,
            onchange: async (e) => {
              const v = Math.min(max, Math.max(min, Math.round(+e.target.value) || min));
              e.target.value = String(v);
              await onsave(v);
              await app?.reloadSettings();
            } }));
      const save = (key) => (v) => store.saveSettings({ [key]: v });
      const builtIn = platform && !platform.planUsage ? CO.estimateFor(platform.id, { plans: { [platform.id]: app.plan() } }) : null;
      const own = (builtIn && s.limits[platform.id]) || {};
      const saveLimit = (key) => (v) => {
        own[key] = v;
        return store.saveSettings({ limits: { ...s.limits, [platform.id]: own } });
      };
      body().append(
        h('b', {}, 'How to move a chat'),
        ...CO.MODES.map((m, i) =>
          h('label', { class: 'row item', style: 'flex-wrap:nowrap;align-items:flex-start' },
            h('input', { type: 'radio', name: 'co-default-mode', value: m.id, checked: s.carryMode === m.id, onchange: async () => (await save('carryMode')(m.id), await app?.reloadSettings()) }),
            h('div', {}, h('b', {}, `${i + 1}. ${m.name}`), h('div', { class: 'sub' }, m.detail)))),
        toggle('askBrief', 'Ask the AI to write handoff notes first'),
        number('Lean: most tokens kept word for word', s.leanTokens, 1000, 200000, save('leanTokens')),
        h('b', { class: 'sep' }, 'Saved notes (for when you hit a limit)'),
        number('Suggest saving at this % of context', s.notesAtContext, 10, 95, save('notesAtContext')),
        number('Or at this % of your usage limit', s.notesAtUsage, 10, 99, save('notesAtUsage')),
        toggle('autoNotes', 'Save notes automatically (sends a message in the chat for you)'),
        h('b', { class: 'sep' }, 'When to move to a new chat'),
        number('Turn orange at this % of the context window', s.warnPercent, 5, 95, save('warnPercent')),
        number('Glow red at this % of the context window', s.redPercent, 10, 95, save('redPercent')),
        number('Or at this many tokens (0 = off)', s.limitTokens, 0, 2000000, save('limitTokens')),
        number('Remind me again every (minutes)', s.remindMinutes, 1, 120, save('remindMinutes')),
        toggle('alertSound', 'Play a sound with the reminder'),
        ...(builtIn
          ? [
              h('b', { class: 'sep' }, `${platform.name} usage estimate`),
              h('div', { class: 'sub' }, `${platform.name} does not report usage, so messages are counted here against an estimate. Change it if you know your plan's real limits. 0 keeps the estimate.`),
              number(`Messages per session (estimate ${builtIn.session})`, own.session || 0, 0, 100000, saveLimit('session')),
              number(`Session length in hours (estimate ${builtIn.hours})`, own.hours || 0, 0, 168, saveLimit('hours')),
              number(`Messages per week (estimate ${builtIn.week})`, own.week || 0, 0, 1000000, saveLimit('week')),
            ]
          : []),
        h('b', { class: 'sep' }, 'General'),
        toggle('meter', 'Show the floating usage and context bar'),
        toggle('autoSend', 'Send the handoff automatically in the new chat'),
        toggle('counter', 'Word and token counter by the message box'),
        toggle('quickInsert', '// prompts and @@ chat references'),
        toggle('sound', 'Play a sound when a reply finishes'),
        toggle('autoIndex', 'Index my chats in the background for search'),
        toggle('hideFiled', 'Hide chats already in a folder from the list'),
        toggle('rtl', 'Right-to-left chat text'),
        h('label', { class: 'row' }, 'Chats to index per site', select(String(s.indexLimit), [['50', '50'], ['150', '150'], ['500', '500'], ['100000', 'All']], (v) => store.saveSettings({ indexLimit: +v }), 'Index limit')),
        h('div', { class: 'row sep' }, btn('Back up my data', async () => download({ name: 'carryover-backup.json', mime: 'application/json', body: JSON.stringify(await store.backup(), null, 2) })), h('span', { class: 'sub' }, 'Restore:'), file),
        h('div', { class: 'row' }, btn('Clear search index', async () => {
          if (!(await CO.ui.confirm('Clear index', 'Remove the local copy of your chats? Your folders and prompts stay, and nothing changes on the AI sites.', 'Clear'))) return;
          await store.forgetChats((await store.chats()).map(keyOf));
          render();
        }, { class: 'danger' })),
        h('p', { class: 'sub' }, 'Shortcuts: Alt+Shift+O panel, Alt+Shift+F find, Alt+Shift+C carry forward, Ctrl+Shift+. search everything. Change them at chrome://extensions/shortcuts.')
      );
    }

    const TABS = [
      ['chats', 'Chats', chatsTab],
      ...(app ? [['chat', 'This chat', chatTab]] : []),
      ['prompts', 'Prompts', promptsTab],
      ['bookmarks', 'Bookmarks', bookmarksTab],
      ['usage', 'Usage', usageTab],
      ['settings', 'Settings', settingsTab],
    ];

    async function render() {
      if (!el) return;
      const seq = ++renderSeq;
      el.querySelectorAll('.tabs button').forEach((b) => b.setAttribute('aria-selected', String(b.dataset.tab === tab)));
      const old = body();
      const fresh = h('div', { class: 'body' });
      old.replaceWith(fresh);
      try {
        await TABS.find(([id]) => id === tab)[2]();
      } catch (e) {
        if (!CO.ui.alive()) return CO.ui.lost();
        console.error('[CarryOver]', e);
        if (seq === renderSeq) body().append(h('p', {}, `Something went wrong: ${e.message}`));
      }
    }

    function close() {
      if (full) return;
      el?.remove();
      el = null;
    }

    function open(which) {
      if (which) tab = which;
      if (!el) {
        el = h('div', { class: `panel card${full ? ' full' : ''}`, role: 'dialog', 'aria-label': 'CarryOver' },
          h('header', {},
            h('div', { class: 'row' }, h('b', { class: 'grow' }, 'CarryOver'), !full && btn('✕', close, { class: 'icon', 'aria-label': 'Close panel' })),
            h('div', { class: 'tabs', role: 'tablist' }, TABS.map(([id, label]) => btn(label, () => ((tab = id), render()), { role: 'tab', 'data-tab': id })))),
          h('div', { class: 'body' }));
        el.addEventListener('keydown', (e) => e.key === 'Escape' && close());
        CO.ui.root().append(el);
      }
      return render();
    }

    return { open, close, toggle: () => (el ? close() : open()), isOpen: () => !!el, exportCurrent };
  };
})((globalThis.CO = globalThis.CO || {}));
