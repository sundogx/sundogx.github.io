// Small accessibility hooks that need no change to app.js (feature: ux).
// Every dialog gets an accessible name from its first heading (screen readers announced "dialog" with no name).
(function () {
  const root = document.getElementById('modalRoot');
  if (!root || typeof MutationObserver === 'undefined') return;
  let n = 0;
  const name = () => {
    const m = root.querySelector('.modal[role="dialog"]');
    if (!m || m.hasAttribute('aria-label') || m.hasAttribute('aria-labelledby')) return;
    const h = m.querySelector('h1, h2, h3, h4');
    if (h) { if (!h.id) h.id = 'mdlh' + (++n); m.setAttribute('aria-labelledby', h.id); }
    else m.setAttribute('aria-label', 'Dialog');
  };
  new MutationObserver(name).observe(root, { childList: true, subtree: true });
})();
// ux4: the table's More menu (a drop-down on wide screens) closes on Escape or a click outside it; Escape puts focus back on More.
(function () {
  const btn = document.getElementById('moreBtn'), bar = btn && btn.closest('.topbar');
  if (!bar) return;
  const close = () => { bar.classList.remove('open'); btn.setAttribute('aria-expanded', 'false'); };
  document.addEventListener('click', e => { if (bar.classList.contains('open') && !bar.contains(e.target)) close(); });
  // wide screens: the menu is #toolsBox (a drop-down); phones: the whole More row (#moreBox)
  const wide = typeof matchMedia === 'function' ? matchMedia('(min-width: 561px) and (not ((orientation: landscape) and (max-height: 520px)))') : null;
  const tools = document.getElementById('toolsBox');
  const menu = () => wide && wide.matches ? tools : document.getElementById('moreBox');
  const firstTool = () => [...tools.querySelectorAll('button:not(:disabled)')].find(b => b.offsetParent);
  const sync = () => { const m = menu(); if (m) btn.setAttribute('aria-controls', m.id); };
  sync(); if (wide && wide.addEventListener) wide.addEventListener('change', sync);
  // focus leaving the menu (Tab past its last item, or anywhere else) closes it
  document.addEventListener('focusin', e => { if (!bar.classList.contains('open')) return; const m = menu(); if (e.target !== btn && !(m && m.contains(e.target))) close(); });
  // wide screens: More sits at the right end but before the bar's other buttons in the page, so move focus into the menu it opens
  btn.addEventListener('click', () => {
    if (!bar.classList.contains('open') || !tools || getComputedStyle(tools).position !== 'absolute') return;
    const first = firstTool();
    if (first) first.focus();
  });
  if (tools) tools.addEventListener('keydown', e => {
    if (e.key !== 'Tab' || !e.shiftKey || !bar.classList.contains('open') || menu() !== tools || e.target !== firstTool()) return;
    // The toolbar buttons between More and its drop-down are skipped when returning to More.
    e.preventDefault();
    close();
    btn.focus();
  });
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && bar.classList.contains('open') && !document.querySelector('#modalRoot .modal')) { close(); btn.focus(); } });
})();
// Home screen labels from saved state (Continue practice, Daily deals board n of 4) before the home screen is shown
// (style.css keeps it hidden until .home-ready): init in app.js sets them only after an await, and the longer daily label
// wrapped the mode buttons onto a third row, moving everything below by 46 px (layout shift 0.075 on reload).
try { if (typeof renderPracticeBtn === 'function') renderPracticeBtn(); if (typeof Notify !== 'undefined' && Notify.lobbyUI) Notify.lobbyUI(); /* ux4: the open tables filter, which notify.js adds at DOMContentLoaded and so moved Refresh after the first paint */ if (typeof Daily !== 'undefined') Daily.renderHome(); } catch (e) { }
document.documentElement.classList.add('home-ready'); // style.css shows the home screen from here on
// polish31: an online table's code on a phone. The bar gives "Code ABCDE" only the room left over (qa30), so the table
// doesn't move when Last trick, Undo and Claim come and go; at 360-390 px that cut it to about 40 px. A tap on the cut
// code shows it whole, and with More open the title's row has it in full at its right end (#moreCode; style.css shows it
// only there: in the More row it pushed Leave table onto a new row, review r31 F2).
(function () {
  const code = document.getElementById('tCode'), title = document.getElementById('tName');
  if (!code || !title || typeof MutationObserver === 'undefined') return;
  const line = document.createElement('span'); line.className = 'code'; line.id = 'moreCode';
  title.after(line);
  // small36 (review r31 F3): a button for the keyboard too (Tab, then Enter or Space shows the code), while it has a code;
  // still the span, so it looks the same
  code.setAttribute('role', 'button');
  const sync = () => { if (line.textContent !== code.textContent) line.textContent = code.textContent; code.tabIndex = code.textContent ? 0 : -1; };
  new MutationObserver(sync).observe(code, { childList: true, characterData: true, subtree: true }); sync();
  const show = all => { if (code.textContent && (all || code.scrollWidth > code.clientWidth + 1) && typeof toast === 'function') toast(code.textContent); };
  code.addEventListener('click', () => show(false));
  code.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); show(true); } });
})();
