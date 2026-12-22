(function (CO) {
  const ui = (CO.ui = {});

  ui.h = (tag, props = {}, ...children) => {
    const el = document.createElement(tag);
    for (const [k, v] of Object.entries(props || {})) {
      if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
      else if (k === 'class') el.className = v;
      else if (k === 'style') el.style.cssText = v;
      else if (k === 'value' || (k in el && typeof v !== 'string')) el[k] = v;
      else if (v !== false && v != null) el.setAttribute(k, v);
    }
    el.append(...children.flat().filter((c) => c != null && c !== false));
    return el;
  };
  const h = ui.h;

  ui.CSS = `
:host,.co{--accent:#1a73e8;--ok:#22c55e;--warn:#f59e0b;--crit:#ef4444;--bg:#fff;--surface:#f7f7f5;--text:#1f2937;--sub:#6b7280;--border:#e5e7eb;--track:#e8e8e6}
.co[data-theme=dark]{--bg:#1f1f23;--surface:#2a2a30;--text:#ececf0;--sub:#a1a1aa;--border:#3a3a42;--track:#3a3a42}
.co{font:13px/1.45 ui-sans-serif,-apple-system,"Segoe UI",Roboto,sans-serif;color:var(--text)}
.co *{box-sizing:border-box}
.co button,.co input,.co select,.co textarea{font:inherit;color:inherit}
.co button{cursor:pointer;background:var(--surface);border:1px solid var(--border);border-radius:8px;padding:5px 10px}
.co button:hover:not(:disabled){border-color:var(--accent)}
.co button:disabled{opacity:.5;cursor:default}
.co button:focus-visible,.co input:focus-visible,.co select:focus-visible,.co textarea:focus-visible{outline:2px solid var(--accent);outline-offset:1px}
.co button.primary{background:var(--accent);border-color:var(--accent);color:#fff;font-weight:600}
.co button.icon{background:transparent;border-color:transparent;padding:2px 6px}
.co button.danger{color:var(--crit)}
.co input,.co select,.co textarea{background:var(--bg);border:1px solid var(--border);border-radius:8px;padding:6px 8px;max-width:100%}
.co textarea{width:100%;resize:vertical;min-height:90px}
.co input[type=checkbox]{margin:0}
.card{background:var(--bg);border:1px solid var(--border);border-radius:14px;box-shadow:0 12px 36px rgba(0,0,0,.18)}
.row{display:flex;align-items:center;gap:8px;flex-wrap:wrap}
.grow{flex:1;min-width:0}
.ellipsis{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.sub{color:var(--sub);font-size:11.5px}
.dock{position:fixed;right:24px;bottom:96px;z-index:2147483000;display:flex;flex-direction:column;align-items:flex-end;gap:10px;pointer-events:none}
.dock>*{pointer-events:auto}
.pill{display:flex;align-items:center;gap:8px;border-radius:999px!important;padding:4px 12px 4px 4px!important;background:var(--bg)!important;box-shadow:0 4px 14px rgba(0,0,0,.14)}
.ring{--fill:var(--ok);width:34px;height:34px;border-radius:50%;display:grid;place-items:center;position:relative;background:conic-gradient(var(--fill) var(--deg,0deg),var(--track) 0)}
.ring::after{content:"";position:absolute;inset:4px;border-radius:50%;background:var(--bg)}
.ring b{position:relative;z-index:1;font-size:10px}
.warn .ring,.ring.warn{--fill:var(--warn)}.crit .ring,.ring.crit{--fill:var(--crit)}
.meter-card{width:308px;padding:14px;max-height:48vh;overflow:auto}
.bar{height:6px;border-radius:6px;background:var(--track);overflow:hidden;margin:6px 0}
.bar i{display:block;height:100%;background:var(--ok)}
.bar i.warn{background:var(--warn)}.bar i.crit{background:var(--crit)}
.note{margin-top:8px;padding:7px 10px;border-radius:9px;font-weight:600;font-size:12px;background:var(--surface)}
.note.warn{color:var(--warn)}.note.crit{color:var(--crit)}
.sep{border-top:1px solid var(--border);margin-top:10px;padding-top:10px}
.fab{width:46px;height:46px;border-radius:50%!important;background:var(--accent)!important;border:0!important;color:#fff!important;font-size:20px;box-shadow:0 6px 18px rgba(0,0,0,.25)}
.panel{position:fixed;top:12px;bottom:12px;right:12px;width:min(430px,calc(100vw - 24px));z-index:2147483001;display:flex;flex-direction:column;overflow:hidden}
.panel.full{position:static;width:100%;height:calc(100vh - 32px)}
.panel header{padding:10px 12px;border-bottom:1px solid var(--border)}
.tabs{display:flex;gap:4px;margin-top:8px;flex-wrap:wrap}
.tabs button{border-color:transparent;background:transparent;color:var(--sub)}
.tabs button[aria-selected=true]{background:var(--surface);color:var(--text);font-weight:600}
.body{flex:1;overflow:auto;padding:12px;display:flex;flex-direction:column;gap:8px}
.body>*{flex-shrink:0}
.item{border:1px solid var(--border);border-radius:10px;padding:8px 10px}
.item a{color:inherit;text-decoration:none;font-weight:600;display:block}
.tag{font-size:10.5px;border-radius:99px;padding:1px 7px;background:var(--surface);color:var(--sub)}
.folder{cursor:pointer;border-radius:8px;padding:3px 6px;display:flex;gap:6px;align-items:center}
.folder[aria-current=true]{background:var(--surface);font-weight:600}
.dot{width:9px;height:9px;border-radius:50%;flex:none}
.spark{display:flex;align-items:flex-end;gap:2px;height:60px}
.spark i{flex:1;background:var(--accent);border-radius:2px;min-height:2px}
.overlay{position:fixed;inset:0;background:rgba(0,0,0,.45);z-index:2147483002;display:grid;place-items:center;padding:16px}
.modal{width:min(520px,100%);max-height:85vh;overflow:auto;padding:18px;display:flex;flex-direction:column;gap:10px}
.modal h2{margin:0;font-size:16px}
.toast{position:fixed;left:50%;bottom:24px;transform:translateX(-50%);z-index:2147483003;padding:10px 16px;max-width:90vw}
.menu{position:fixed;z-index:2147483002;width:340px;max-height:260px;overflow:auto;padding:6px}
.menu button{display:block;width:100%;text-align:left;border-color:transparent;background:transparent}
.menu button[aria-selected=true]{background:var(--surface)}
.counter{position:fixed;z-index:2147482000;display:flex;align-items:center;gap:7px;cursor:move;touch-action:none;user-select:none;white-space:nowrap;font-size:13px;font-weight:600;color:var(--text);background:var(--bg);border:1px solid var(--border);border-radius:99px;padding:4px 12px 4px 9px;box-shadow:0 3px 10px rgba(0,0,0,.16)}
.counter::before{content:"⠿";font-size:14px;color:var(--sub)}
.counter:hover{border-color:var(--accent)}
.hud{width:264px;padding:0;overflow:hidden}
.plan{display:flex;align-items:center;gap:8px;padding:8px 10px;border-bottom:1px solid var(--border)}
.plan .sub{margin-left:auto;text-align:right}
.seg{display:grid;grid-template-columns:repeat(3,46px);position:relative;background:var(--track);border-radius:99px;padding:2px;flex:none}
.seg::before{content:"";position:absolute;top:2px;bottom:2px;left:2px;width:46px;border-radius:99px;background:var(--accent);transform:translateX(calc(var(--at) * 100%));transition:transform .15s}
.co .seg button{position:relative;background:transparent;border:0;border-radius:99px;padding:2px 0;font-size:11.5px}
.co .seg button[aria-checked=true]{color:#fff;font-weight:700}.hud .grip{cursor:move;touch-action:none;user-select:none;padding:8px 10px 4px;flex-wrap:nowrap}
.hud section{padding:2px 10px 8px}
.hud .bar{margin:3px 0 6px;position:relative}
.hud .context{display:block;width:100%;text-align:left;background:transparent;border:0;border-top:1px solid var(--border);border-radius:0;padding:8px 10px}
.bar .mark{position:absolute;top:0;bottom:0;width:2px;background:var(--crit);border-radius:0}
.bar .mark.warn{background:var(--warn)}
.bar.glow{height:8px}
.hud .move{display:flex;gap:6px;padding:0 10px 10px}
.glow{border-color:var(--crit)!important;box-shadow:0 0 0 2px var(--crit),0 0 22px 4px rgba(239,68,68,.65)!important;animation:co-glow 1.4s ease-in-out infinite}
@keyframes co-glow{50%{box-shadow:0 0 0 2px var(--crit),0 0 6px 1px rgba(239,68,68,.35)}}
@media (prefers-reduced-motion:reduce){.glow{animation:none}}
.reminder{position:fixed;top:16px;left:50%;transform:translateX(-50%);z-index:2147483002;width:min(440px,calc(100vw - 24px));padding:12px 14px}
.tiles{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:8px}
.co button.tile{display:flex;align-items:center;gap:8px;padding:10px;border-width:2px;text-align:left}
.co button.tile[aria-checked=true]{border-color:var(--accent);background:rgba(26,115,232,.14);font-weight:700}
.tile small{display:block;color:var(--sub);font-weight:400;font-size:10.5px}
.tile .dot{width:12px;height:12px}
.step{display:flex;align-items:center;gap:8px;font-weight:700;font-size:14px;margin-top:4px}
.step i{font-style:normal;width:22px;height:22px;border-radius:50%;background:var(--accent);color:#fff;display:grid;place-items:center;font-size:12px;flex:none}
.choice{display:flex;gap:8px;align-items:flex-start;cursor:pointer}
.choice:has(input:checked){border-color:var(--accent);box-shadow:0 0 0 1px var(--accent)}
.choice:has(input:disabled){opacity:.55;cursor:default}
.co button.big{width:100%;padding:11px;font-size:14px;position:sticky;bottom:0;flex-shrink:0;box-shadow:0 0 0 6px var(--bg)}
.actions{display:grid;grid-template-columns:1fr 1fr;gap:8px}
.co button.action{display:flex;flex-direction:column;align-items:flex-start;gap:2px;padding:10px 12px;text-align:left;border-width:2px}
.action b{font-size:14px}
.action span{font-size:11px;opacity:.8;font-weight:400}
.co button.outline{border-color:var(--accent);color:var(--accent);font-weight:600}
.hud .move button{flex:1;white-space:nowrap}.hud .move button.primary{flex:1.5}
[hidden]{display:none!important}
`;

  let root = null;
  ui.root = () => {
    if (root?.isConnected) return root;
    const host = h('div', { id: 'carryover-root' });
    const shadow = host.attachShadow({ mode: 'open' });
    root = h('div', { class: 'co' });
    shadow.append(h('style', {}, ui.CSS), root);
    for (const type of ['keydown', 'keyup', 'keypress', 'paste'])
      host.addEventListener(type, (e) => e.stopPropagation());
    document.documentElement.append(host);
    ui.theme();
    return root;
  };
  ui.mount = (el) => (root = el);

  ui.theme = () => {
    if (!root) return;
    const bg = getComputedStyle(document.body).backgroundColor.match(/[\d.]+/g)?.map(Number);
    const dark =
      bg && bg[3] !== 0
        ? bg[0] * 0.299 + bg[1] * 0.587 + bg[2] * 0.114 < 128
        : document.documentElement.classList.contains('dark') || matchMedia('(prefers-color-scheme: dark)').matches;
    root.dataset.theme = dark ? 'dark' : 'light';
  };

  ui.toast = (message, ms = 4500) => {
    ui.root().querySelector('.toast')?.remove();
    const el = h('div', { class: 'toast card', role: 'status' }, message);
    ui.root().append(el);
    if (ms) setTimeout(() => el.remove(), ms);
    return el;
  };

  ui.modal = (title, ...content) => {
    const close = () => overlay.remove();
    const overlay = h(
      'div',
      { class: 'overlay', onclick: (e) => e.target === overlay && close() },
      h(
        'div',
        { class: 'modal card', role: 'dialog', 'aria-label': title },
        h('div', { class: 'row' }, h('h2', { class: 'grow' }, title), h('button', { class: 'icon', 'aria-label': 'Close', onclick: close }, '✕')),
        ...content
      )
    );
    ui.root().append(overlay);
    return { close, el: overlay };
  };

  ui.alive = () => !globalThis.chrome?.runtime || !!chrome.runtime.id;
  ui.lost = () => {
    const el = ui.root();
    if (el.querySelector('.lost')) return;
    el.replaceChildren(
      h('div', { class: 'reminder card lost', role: 'alert' },
        h('b', {}, 'CarryOver was reloaded'),
        h('div', { class: 'sub' }, 'Refresh this page to keep using it. Copy any unsent message first.'),
        h('div', { class: 'row', style: 'margin-top:8px' },
          h('button', { class: 'primary', onclick: () => location.reload() }, 'Refresh page'),
          h('button', { onclick: () => el.replaceChildren(h('span', { class: 'lost', hidden: true })) }, 'Later')))
    );
  };

  ui.form = (title, fields, action = 'Save') =>
    new Promise((resolve) => {
      const inputs = fields.map((f) =>
        h(f.multiline ? 'textarea' : 'input', { 'aria-label': f.label, placeholder: f.label, value: f.value || '' })
      );
      const done = (v) => (modal.close(), resolve(v));
      const submit = () => done(Object.fromEntries(fields.map((f, i) => [f.name, inputs[i].value])));
      const modal = ui.modal(
        title,
        ...fields.flatMap((f, i) => [h('label', { class: 'sub' }, f.label), inputs[i]]),
        h('div', { class: 'row' }, h('button', { class: 'primary', onclick: submit }, action), h('button', { onclick: () => done(null) }, 'Cancel'))
      );
      modal.el.addEventListener('click', (e) => (e.target === modal.el || e.target.getAttribute('aria-label') === 'Close') && resolve(null));
      inputs.forEach((i, n) => fields[n].multiline || i.addEventListener('keydown', (e) => e.key === 'Enter' && submit()));
      inputs[0]?.focus();
    });

  ui.confirm = (title, message, action = 'Confirm') =>
    new Promise((resolve) => {
      const done = (v) => (modal.close(), resolve(v));
      const modal = ui.modal(
        title,
        h('p', {}, message),
        h('div', { class: 'row' }, h('button', { class: 'primary', onclick: () => done(true) }, action), h('button', { onclick: () => done(false) }, 'Cancel'))
      );
      modal.el.addEventListener('click', (e) => (e.target === modal.el || e.target.getAttribute('aria-label') === 'Close') && resolve(false));
    });

  ui.copyBox = (title, message, text, file) => {
    const area = h('textarea', { value: text, readOnly: true, style: 'min-height:200px' });
    ui.modal(
      title,
      h('p', {}, message),
      area,
      h(
        'div',
        { class: 'row' },
        h('button', { class: 'primary', onclick: () => navigator.clipboard.writeText(text).then(() => ui.toast('Copied')).catch(() => area.select()) }, 'Copy'),
        file && h('button', { onclick: () => CO.dom.download(file.name, 'text/markdown', file.content) }, 'Download history file')
      )
    );
  };
})((globalThis.CO = globalThis.CO || {}));
