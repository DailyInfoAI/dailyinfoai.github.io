// Popovers: the impact badge's scale and the index chips' chart panel. CSS opens them on hover
// and keyboard focus; this adds tap to open, tap elsewhere to close and Escape, which touch
// browsers do not give reliably with CSS alone. A tap inside an open panel leaves it open.
(function () {
  function closeAll(except) {
    document.querySelectorAll('.scale.open').forEach(function (s) {
      if (s !== except) s.classList.remove('open');
    });
    var a = document.activeElement;
    if (a && a.closest && a.closest('.scale') && a.closest('.scale') !== except) a.blur();
  }
  document.addEventListener('pointerdown', function (e) {
    closeAll(e.target.closest ? e.target.closest('.scale') : null);
  });
  document.addEventListener('click', function (e) {
    var s = e.target.closest ? e.target.closest('.scale') : null;
    if (!s || e.target.closest('.panel')) return;
    if (s.classList.toggle('open') === false && document.activeElement) document.activeElement.blur();
  });
  // The latest block on the index page: its chart panel is the same popover as on a daily page,
  // but empty until first asked for (hover, keyboard focus or tap), then loaded once from the
  // day's HTML fragment. Until then, and if that fails, it holds a link to the daily page.
  function fill(e) {
    var s = e.target.closest ? e.target.closest('.scale') : null;
    var panel = s && s.querySelector('.panel[data-src]');
    if (!panel || !window.fetch) return;
    var src = panel.getAttribute('data-src');
    panel.removeAttribute('data-src');   // asked for once
    fetch(src).then(function (r) {
      if (!r.ok) throw new Error(r.status);
      return r.text();
    }).then(function (html) {
      panel.innerHTML = html;   // our own generated fragment, same origin
    }).catch(function () {});
  }
  ['mouseover', 'focusin', 'pointerdown'].forEach(function (type) {
    document.addEventListener(type, fill);
  });
  // Archive rows on the index page: the chips are a link to the daily page. A plain click opens
  // that day's chart panel under the row instead, loaded once from its small HTML fragment. If
  // the fragment cannot be loaded, the row offers the link to the daily page.
  document.addEventListener('click', function (e) {
    var a = e.target.closest ? e.target.closest('a[data-panel]') : null;
    if (!a || e.button || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || !window.fetch) return;
    e.preventDefault();
    var row = a.closest('li'), box = row.querySelector('.rowpanel');
    if (box) {
      box.hidden = !box.hidden;
      a.setAttribute('aria-expanded', String(!box.hidden));
      return;
    }
    box = document.createElement('div');
    box.className = 'rowpanel';
    box.textContent = 'Loading charts\u2026';
    row.appendChild(box);
    a.setAttribute('aria-expanded', 'true');
    fetch(a.getAttribute('data-panel')).then(function (r) {
      if (!r.ok) throw new Error(r.status);
      return r.text();
    }).then(function (html) {
      box.innerHTML = html;   // our own generated fragment, same origin
    }).catch(function () {
      box.textContent = 'The charts could not be loaded. ';
      var link = document.createElement('a');
      link.href = a.getAttribute('href');
      link.textContent = 'Open the daily page';
      box.appendChild(link);
    });
  });
  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape') closeAll(null);
  });
})();
