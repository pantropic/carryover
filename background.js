const SITES = ['https://chatgpt.com/*', 'https://claude.ai/*', 'https://gemini.google.com/*', 'https://grok.com/*', 'https://www.kimi.com/*', 'https://chat.qwen.ai/*'];
const searchPage = () => chrome.tabs.create({ url: chrome.runtime.getURL('pages/search.html') });

chrome.runtime.onMessage.addListener((msg, sender, reply) => {
  if (msg?.type !== 'open' || !SITES.some((s) => msg.url?.startsWith(s.slice(0, -1)))) return false;
  chrome.tabs
    .create({ url: msg.url, ...(sender.tab ? { index: sender.tab.index + 1, openerTabId: sender.tab.id } : {}) })
    .then(() => reply({ ok: true }), () => reply({ ok: false }));
  return true;
});

chrome.commands.onCommand.addListener(async (name) => {
  if (name === 'search-all') return searchPage();
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (tab?.id) chrome.tabs.sendMessage(tab.id, { type: 'command', name }).catch(() => {});
});
