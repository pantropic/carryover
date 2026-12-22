(function (CO) {
  CO.PLATFORMS = {
    chatgpt: { name: 'ChatGPT', color: '#10a37f', host: 'chatgpt.com', newChat: 'https://chatgpt.com/', url: (id) => `https://chatgpt.com/c/${id}` },
    claude: { name: 'Claude', color: '#d97757', host: 'claude.ai', newChat: 'https://claude.ai/new', url: (id) => `https://claude.ai/chat/${id}` },
    gemini: { name: 'Gemini', color: '#4285f4', host: 'gemini.google.com', newChat: 'https://gemini.google.com/app', url: (id) => `https://gemini.google.com/app/${id}` },
    grok: { name: 'Grok', color: '#71717a', host: 'grok.com', newChat: 'https://grok.com/', url: (id) => `https://grok.com/c/${id}` },
    kimi: { name: 'Kimi', color: '#1f6feb', host: 'www.kimi.com', alias: 'kimi.com', newChat: 'https://www.kimi.com/', url: (id) => `https://www.kimi.com/chat/${id}` },
    qwen: { name: 'Qwen', color: '#7c3aed', host: 'chat.qwen.ai', newChat: 'https://chat.qwen.ai/', url: (id) => `https://chat.qwen.ai/c/${id}` },
  };

  CO.uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
  CO.sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  CO.chatKey = (platform, id) => `${platform}:${id}`;
  CO.fmtTokens = (n) =>
    n >= 1e6 ? `${+(n / 1e6).toFixed(1)}M` : n >= 1e3 ? `${+(n / 1e3).toFixed(n >= 1e4 ? 0 : 1)}k` : String(n);
  CO.safeFileName = (s) =>
    (s || 'chat').replace(/[\\/:*?"<>|\u0000-\u001f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80) || 'chat';

  CO.waitFor = async (fn, timeout = 10000, step = 200) => {
    const end = Date.now() + timeout;
    for (;;) {
      const v = fn();
      if (v) return v;
      if (Date.now() >= end) return null;
      await CO.sleep(step);
    }
  };
})((globalThis.CO = globalThis.CO || {}));
