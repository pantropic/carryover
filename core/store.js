(function (CO) {
  const mem = new Map();
  const area = () => globalThis.chrome?.storage?.local;

  const get = async (key, fallback) => {
    const v = area() ? (await area().get(key))[key] : mem.get(key);
    return v === undefined ? fallback : structuredClone(v);
  };
  const set = async (key, value) => {
    if (area()) await area().set({ [key]: value });
    else mem.set(key, structuredClone(value));
  };
  const remove = async (keys) => {
    if (area()) await area().remove(keys);
    else [].concat(keys).forEach((k) => mem.delete(k));
  };
  const all = async () => (area() ? await area().get(null) : Object.fromEntries(mem));

  const DEFAULTS = {
    meter: true, counter: true, sound: false, autoSend: false, rtl: false,
    quickInsert: true, autoIndex: true, indexLimit: 150, hideFiled: false, windows: {},
    carryMode: 'lean', askBrief: true, leanTokens: 8000, autoNotes: false, notesAtContext: 50, notesAtUsage: 80, warnPercent: 50, redPercent: 65, limitTokens: 0, remindMinutes: 3, alertSound: true,
    limits: {},
    plans: {},
    seenPlans: {},
  };

  const store = (CO.store = { get, set, remove, all });

  store.settings = async () => ({ ...DEFAULTS, ...(await get('settings', {})) });
  store.saveSettings = async (patch) => set('settings', { ...(await store.settings()), ...patch });

  store.putChat = async (chat) => {
    const key = `chat:${CO.chatKey(chat.platform, chat.id)}`;
    const old = await get(key, {});
    const next = { ...old, ...chat };
    if (!chat.messages?.length && old.messages) next.messages = old.messages;
    await set(key, next);
    return next;
  };
  store.getChat = (platform, id) => get(`chat:${CO.chatKey(platform, id)}`);
  store.chats = async () =>
    Object.entries(await all())
      .filter(([k]) => k.startsWith('chat:'))
      .map(([, v]) => v);
  store.forgetChats = (keys) => remove(keys.map((k) => `chat:${k}`));

  const LISTS = { folders: [], filed: {}, tags: {}, pins: [], prompts: [], chains: [], bookmarks: [] };
  store.library = async () => {
    const out = {};
    for (const [k, v] of Object.entries(LISTS)) out[k] = await get(k, structuredClone(v));
    return out;
  };

  store.deleteFolder = async (id) => {
    const { folders, filed } = await store.library();
    const doomed = new Set([id]);
    for (let grew = true; grew; ) {
      grew = false;
      for (const f of folders)
        if (doomed.has(f.parent) && !doomed.has(f.id)) (doomed.add(f.id), (grew = true));
    }
    await set('folders', folders.filter((f) => !doomed.has(f.id)));
    await set('filed', Object.fromEntries(Object.entries(filed).filter(([, f]) => !doomed.has(f))));
  };

  store.backup = async () => {
    const data = await store.library();
    data.settings = await store.settings();
    return { app: 'carryover', version: 1, data };
  };
  store.restore = async (backup) => {
    if (backup?.app !== 'carryover' || !backup.data) throw new Error('Not a CarryOver backup file');
    for (const k of [...Object.keys(LISTS), 'settings']) {
      const v = backup.data[k];
      if (v && typeof v === 'object' && Array.isArray(v) === Array.isArray(LISTS[k] ?? {})) await set(k, v);
    }
  };
})((globalThis.CO = globalThis.CO || {}));
