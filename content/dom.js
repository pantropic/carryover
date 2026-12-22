(function (CO) {
  const visible = (el) => el && el.getClientRects().length > 0;
  const first = (selectors) => {
    for (const s of selectors) {
      const el = [...document.querySelectorAll(s)].filter(visible).pop();
      if (el) return el;
    }
    return null;
  };

  const dom = (CO.dom = { first });

  dom.composer = (p) => first(p.composer);
  dom.read = (el) => (!el ? '' : el.tagName === 'TEXTAREA' ? el.value : el.innerText.replace(/\n{3,}/g, '\n\n').trim());

  dom.write = async (el, text) => {
    const landed = () => {
      const squash = (s) => s.replace(/\s+/g, '');
      const got = squash(dom.read(el));
      const want = squash(text);
      return got.length >= want.length * 0.9 && got.includes(want.slice(-30));
    };
    el.focus();
    if (el.tagName === 'TEXTAREA') {
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set.call(el, text);
      el.dispatchEvent(new Event('input', { bubbles: true }));
      return landed();
    }
    const selectAll = async () => {
      const range = document.createRange();
      range.selectNodeContents(el);
      getSelection().removeAllRanges();
      getSelection().addRange(range);
      await CO.sleep(80);
    };
    if (!text) {
      await selectAll();
      document.execCommand('delete');
      return true;
    }
    await selectAll();
    document.execCommand('insertText', false, text);
    await CO.sleep(150);
    if (landed()) return true;
    await selectAll();
    const data = new DataTransfer();
    data.setData('text/plain', text);
    el.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }));
    await CO.sleep(250);
    return landed();
  };

  dom.attach = async (p, name, content) => {
    const file = new File([content], name, { type: 'text/markdown' });
    const data = new DataTransfer();
    data.items.add(file);
    const stem = name.slice(0, 12);
    const mentions = () =>
      [...document.querySelectorAll('[title], [aria-label], [data-testid], span, div')].filter(
        (el) =>
          !el.closest('#carryover-root, [contenteditable="true"], textarea') &&
          ((el.getAttribute('title') || '').includes(stem) ||
            (el.getAttribute('aria-label') || '').includes(stem) ||
            (el.childElementCount === 0 && el.textContent.includes(stem)))
      ).length;
    const already = mentions();
    const shown = () => mentions() > already;

    const input = [...document.querySelectorAll('input[type="file"]')].find(
      (i) => !i.accept || /\.md|text|\*/.test(i.accept)
    );
    if (input) {
      input.files = data.files;
      input.dispatchEvent(new Event('change', { bubbles: true }));
      if (await CO.waitFor(shown, 6000, 300)) return true;
    }
    const target = dom.composer(p);
    if (!target) return false;
    for (const type of ['dragenter', 'dragover', 'drop'])
      target.dispatchEvent(new DragEvent(type, { dataTransfer: data, bubbles: true, cancelable: true }));
    return !!(await CO.waitFor(shown, 6000, 300));
  };

  dom.generating = (p) => !!first(p.stop);

  dom.send = async (p) => {
    const button = await CO.waitFor(() => {
      const b = first(p.send);
      return b && !b.disabled && b.getAttribute('aria-disabled') !== 'true' ? b : null;
    }, 20000);
    if (button) {
      button.click();
      return true;
    }
    return false;
  };

  const replies = (p) => p.dom().filter((m) => m.role === 'assistant');
  dom.replyMark = (p) => {
    const bots = replies(p);
    return { count: bots.length, last: bots.at(-1)?.text || '' };
  };

  dom.waitForReply = async (p, mark, { timeout = 240000, stall = 20000, control = {}, complete = () => false } = {}) => {
    const latest = () => {
      const bots = replies(p);
      const text = bots.at(-1)?.text || '';
      return text && (bots.length > mark.count || text !== mark.last) ? text : '';
    };
    const start = Date.now();
    let last = '';
    let stableSince = start;
    let seen = false;
    while (Date.now() - start < timeout) {
      if (control.cancelled) return null;
      if (control.use) return control.text || latest() || null;
      const text = latest();
      const generating = dom.generating(p);
      seen ||= generating || !!text;
      if (!seen && Date.now() - start > 45000) return null;
      if (text !== last) [last, stableSince] = [text, Date.now()];
      const quiet = Date.now() - stableSince;
      if (text && (complete(text) || (!generating && quiet > 2500) || quiet > stall)) return text;
      await CO.sleep(500);
    }
    return null;
  };
  dom.download = (name, mime, body) => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([body], { type: `${mime};charset=utf-8` }));
    a.download = name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  };

  dom.jumpTo = (text) => {
    const needle = text.replace(/[`*_#>\s]+/g, '').slice(0, 40);
    if (!needle) return false;
    const walker = document.createTreeWalker(document.querySelector('main') || document.body, NodeFilter.SHOW_ELEMENT);
    let hit = null;
    for (let el = walker.currentNode; el; el = walker.nextNode())
      if (el.textContent.replace(/[`*_#>\s]+/g, '').includes(needle)) hit = el;
    if (!hit) return false;
    hit.scrollIntoView({ behavior: 'smooth', block: 'center' });
    hit.animate([{ background: 'rgba(99,102,241,.35)' }, { background: 'transparent' }], 1800);
    return true;
  };
})((globalThis.CO = globalThis.CO || {}));
