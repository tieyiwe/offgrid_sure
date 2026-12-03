// Phone menu for the site header. On narrow screens the section links are hidden, so this adds a
// "Menu" button that opens them as a full-width list with large tap targets. Keyboard and screen
// reader friendly: Escape or a tap outside closes it; focus returns to the button.
(function () {
  var header = document.querySelector('header.top');
  var links = header && header.querySelector('.links');
  var actions = header && header.querySelector('.top-actions');
  if (!links || !actions) return;

  var btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'menu-btn';
  btn.setAttribute('aria-expanded', 'false');
  btn.setAttribute('aria-controls', 'site-menu');
  btn.innerHTML = '<span class="menu-icon" aria-hidden="true"><i></i><i></i><i></i></span>';
  btn.setAttribute('aria-label', 'Menu'); // same word in English and French
  actions.appendChild(btn);

  var panel = document.createElement('nav');
  panel.id = 'site-menu';
  panel.className = 'menu-panel';
  panel.hidden = true;
  panel.setAttribute('aria-label', 'Menu');
  // Copies of the header links (data-i18n kept, so the language switch translates them too).
  Array.prototype.forEach.call(links.querySelectorAll('a'), function (a) { panel.appendChild(a.cloneNode(true)); });
  header.appendChild(panel);

  function set(on) {
    panel.hidden = !on;
    btn.setAttribute('aria-expanded', String(on));
    btn.classList.toggle('is-open', on);
    document.documentElement.classList.toggle('menu-open', on);
  }
  btn.addEventListener('click', function () { set(panel.hidden); if (!panel.hidden) panel.querySelector('a').focus(); });
  panel.addEventListener('click', function (e) { if (e.target.closest('a')) set(false); });
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && !panel.hidden) { set(false); btn.focus(); } });
  document.addEventListener('pointerdown', function (e) { if (!panel.hidden && !header.contains(e.target)) set(false); });
  window.matchMedia('(min-width: 860px)').addEventListener('change', function (m) { if (m.matches) set(false); });
})();
