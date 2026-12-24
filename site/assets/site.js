// Small helps for reading: search, copy buttons, links to rules. Every page reads fine without this file.
(() => {
  const root = document.currentScript.dataset.root;
  const $ = (s, el = document) => el.querySelector(s);
  const make = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };
  document.documentElement.classList.add('js');

  // ---------- messages ----------
  const toast = make('div', { className: 'toast', role: 'status' });
  document.body.append(toast);
  let timer;
  const say = (words) => { toast.textContent = words; clearTimeout(timer); timer = setTimeout(() => { toast.textContent = ''; }, 2200); };
  const copy = async (text) => {
    try { await navigator.clipboard.writeText(text); return true; } catch { return false; }
  };

  // ---------- copy buttons on code ----------
  for (const box of document.querySelectorAll('.code')) {
    const b = make('button', { type: 'button', className: 'copy', textContent: 'Copy' });
    b.setAttribute('aria-label', 'Copy this code');
    b.onclick = async () => {
      const ok = await copy($('code', box).textContent);
      b.textContent = ok ? 'Copied' : 'Select it to copy';
      b.classList.toggle('done', ok);
      setTimeout(() => { b.textContent = 'Copy'; b.classList.remove('done'); }, 2000);
    };
    box.append(b);
  }

  // ---------- the number of a rule is its link: a tap also copies it ----------
  document.addEventListener('click', async (e) => {
    const n = e.target.closest('a[data-rule]');
    if (!n || e.metaKey || e.ctrlKey || e.shiftKey) return;
    if (await copy(n.href)) say(`Link to ${n.dataset.rule} copied`);
  });

  // A link to a rule that "only the hard rules" is hiding brings everything back.
  const musts = $('#musts');
  const reveal = () => {
    const at = location.hash && document.getElementById(decodeURIComponent(location.hash.slice(1)));
    if (musts && musts.checked && at && !at.getClientRects().length) { musts.checked = false; at.scrollIntoView(); }
    for (let d = at && at.closest('details:not([open])'); d; d = d.parentElement.closest('details:not([open])')) { d.open = true; at.scrollIntoView(); }
  };
  addEventListener('hashchange', reveal);
  reveal();

  // ---------- where you are, in the side menu ----------
  const marks = [...document.querySelectorAll('.side .sections a')].map((a) => [a, document.getElementById(decodeURIComponent(a.hash.slice(1)))]).filter((m) => m[1]);
  if (marks.length) {
    let last;
    const update = () => {
      let now = null;
      for (const [a, h] of marks) if (h.getBoundingClientRect().top < 140 && h.getClientRects().length) now = a;
      if (now === last) return;
      if (last) last.removeAttribute('aria-current');
      if (now) {
        now.setAttribute('aria-current', 'location');
        const side = now.closest('.side');
        const r = now.getBoundingClientRect(), s = side.getBoundingClientRect();
        if (r.top < s.top + 60 || r.bottom > s.bottom - 60) side.scrollTop += r.top - s.top - s.height / 2;
      }
      last = now;
    };
    let waiting = false;
    addEventListener('scroll', () => { if (!waiting) { waiting = true; requestAnimationFrame(() => { waiting = false; update(); }); } }, { passive: true });
    update();
  }
  // Closing the phone's contents after a tap, so the text is what you see.
  const phone = $('.side-phone');
  if (phone) phone.addEventListener('click', (e) => { if (e.target.closest('a[href^="#"]')) phone.open = false; });

  // ---------- meanings of words open next to the word ----------
  for (const w of document.querySelectorAll('.word')) {
    w.addEventListener('toggle', (e) => {
      if (e.newState !== 'open') return;
      const b = $(`[popovertarget="${w.id}"]`).getBoundingClientRect();
      const box = w.getBoundingClientRect();
      w.style.margin = 0;
      w.style.right = 'auto';
      w.style.left = `${Math.max(16, Math.min(b.left, innerWidth - box.width - 16))}px`;
      w.style.top = `${b.bottom + 8 + box.height < innerHeight ? b.bottom + 8 : Math.max(16, b.top - box.height - 8)}px`;
    });
  }

  // ---------- search ----------
  let index = null, dialog = null, input, list, note, shown = [], at = 0;
  const plain = (s) => s.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '');
  const load = async () => {
    if (index) return;
    const r = await fetch(`${root}search.json`);
    if (!r.ok) throw new Error(r.status);
    index = (await r.json()).map(([url, title, page, words]) => ({ url, title, page, words, t: plain(title), p: plain(page), w: plain(words) }));
  };
  const find = (q) => {
    const words = plain(q).split(/[^\p{L}\p{N}._-]+/u).filter(Boolean);
    if (!words.length) return [];
    const hits = [];
    for (const e of index) {
      let score = 0;
      for (const w of words) {
        const start = new RegExp(`(^|[^\\p{L}\\p{N}])${w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`, 'u');
        const s = e.t === w ? 60 : e.t.startsWith(`${w} `) || e.t.startsWith(`${w}.`) ? 45 : start.test(e.t) ? 25 : start.test(e.p) ? 8 : start.test(e.w) ? 5 : w.length > 3 && (e.t.includes(w) || e.w.includes(w)) ? 1 : 0;
        if (!s) { score = 0; break; }
        score += s;
      }
      if (score && words.length > 1 && (e.t.includes(plain(q).trim()) || e.w.includes(plain(q).trim()))) score += 20;
      if (score) hits.push([score, e]);
    }
    return hits.sort((a, b) => b[0] - a[0]).slice(0, 30).map((h) => h[1]);
  };
  // The words around the first match, with the matches marked. Built from text, never from HTML.
  const marked = (text, q) => {
    const words = plain(q).split(/[^\p{L}\p{N}._-]+/u).filter(Boolean).map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
    const re = new RegExp(`(${words.join('|')})`, 'gi');
    const first = Math.max(0, text.search(re));
    const from = first > 60 ? text.indexOf(' ', first - 50) + 1 : 0;
    const cut = `${from ? '… ' : ''}${text.slice(from, from + 170)}${text.length > from + 170 ? ' …' : ''}`;
    return cut.split(re).map((s, i) => (i % 2 ? make('mark', { textContent: s }) : s));
  };
  const choose = (i) => {
    at = Math.max(0, Math.min(i, shown.length - 1));
    [...list.children].forEach((li, k) => {
      const a = li.firstChild;
      a.setAttribute('aria-selected', k === at);
      if (k === at) { a.scrollIntoView({ block: 'nearest', behavior: 'instant' }); input.setAttribute('aria-activedescendant', a.id); }
    });
  };
  const show = () => {
    const q = input.value.trim();
    shown = index && q ? find(q) : [];
    list.replaceChildren(...shown.map((e, i) => {
      const a = make('a', { href: root + e.url, id: `hit-${i}`, tabIndex: -1 }, make('strong', { textContent: e.title }), make('span', { className: 'in', textContent: e.page === e.title ? '' : e.page }), make('p', {}, ...marked(e.words, q)));
      a.setAttribute('role', 'option');
      a.onclick = () => dialog.close();
      a.onmousemove = () => { if (at !== i) choose(i); };
      const li = make('li', {}, a);
      li.setAttribute('role', 'presentation');
      return li;
    }));
    input.removeAttribute('aria-activedescendant');
    note.textContent = !q ? 'Search every rule, guide, word and field. A rule number works too, like 3.4.2.' : !index ? 'Loading…' : shown.length ? '' : `Nothing found for “${q}”.`;
    note.hidden = !note.textContent;
    if (shown.length) choose(0);
  };
  const open = async () => {
    if (!dialog) {
      input = make('input', { type: 'search', placeholder: 'Search the spec and guides', autocomplete: 'off', spellcheck: false });
      input.setAttribute('aria-label', 'Search the spec and guides');
      input.setAttribute('role', 'combobox');
      input.setAttribute('aria-expanded', 'true');
      input.setAttribute('aria-controls', 'hits');
      list = make('ol', { id: 'hits' });
      list.setAttribute('role', 'listbox');
      list.setAttribute('aria-label', 'Results');
      note = make('p', { className: 'say' });
      note.setAttribute('role', 'status');
      const close = make('button', { type: 'button', textContent: 'Close', onclick: () => dialog.close() });
      const form = make('form', { method: 'dialog' }, input, close);
      form.onsubmit = (e) => { e.preventDefault(); if (shown[at]) { dialog.close(); location.href = root + shown[at].url; } };
      dialog = make('dialog', { className: 'search' }, form, note, list);
      dialog.setAttribute('aria-label', 'Search');
      dialog.onclick = (e) => { if (e.target === dialog) dialog.close(); };
      input.oninput = show;
      input.onkeydown = (e) => {
        if (e.key === 'ArrowDown') { e.preventDefault(); choose(at + 1); }
        if (e.key === 'ArrowUp') { e.preventDefault(); choose(at - 1); }
      };
      document.body.append(dialog);
    }
    dialog.showModal();
    input.select();
    show();
    try { await load(); show(); } catch { note.hidden = false; note.textContent = 'The search file didn’t load. Check your connection and try again.'; }
  };
  for (const b of document.querySelectorAll('[data-search]')) b.onclick = open;
  addEventListener('keydown', (e) => {
    if (e.key !== '/' || e.metaKey || e.ctrlKey || e.altKey || /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName) || e.target.isContentEditable || (dialog && dialog.open)) return;
    e.preventDefault();
    open();
  });
})();
