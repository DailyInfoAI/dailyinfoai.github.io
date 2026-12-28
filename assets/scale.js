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
  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape') closeAll(null);
  });
})();
