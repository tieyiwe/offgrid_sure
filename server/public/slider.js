// "Why you need OffgridSure now" slideshow: auto-advances, swipes on phones, and stops for people
// who are reading (hover, focus, touch) or who prefer reduced motion. No libraries, no tracking.
(function () {
  'use strict';
  document.querySelectorAll('.slider').forEach(function (root) {
    var track = root.querySelector('.slides');
    var slides = Array.prototype.slice.call(track.children);
    var dots = root.querySelector('.dots');
    var pauseBtn = root.querySelector('.slider-pause');
    var delay = Number(root.getAttribute('data-autoplay')) || 7000;
    var reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    var index = 0, timer = null, userPaused = reduced, hovering = false, visible = true;

    slides.forEach(function (s, i) {
      var b = document.createElement('button');
      b.type = 'button';
      b.setAttribute('role', 'tab');
      b.setAttribute('aria-label', String(i + 1));
      b.addEventListener('click', function () { go(i); stop(true); });
      dots.appendChild(b);
    });

    function mark() {
      Array.prototype.forEach.call(dots.children, function (d, i) { d.setAttribute('aria-selected', i === index ? 'true' : 'false'); });
    }
    function go(i) {
      index = (i + slides.length) % slides.length;
      track.scrollTo({ left: slides[index].offsetLeft - track.offsetLeft, behavior: reduced ? 'auto' : 'smooth' });
      mark();
    }
    function tick() { go(index + 1); }
    function start() {
      clearInterval(timer);
      timer = null;
      if (!userPaused && !hovering && visible && !document.hidden) timer = setInterval(tick, delay);
    }
    function stop(byUser) {
      if (byUser) { userPaused = true; pauseBtn.setAttribute('aria-pressed', 'true'); pauseBtn.setAttribute('aria-label', 'Play'); pauseBtn.textContent = '\u25B6'; }
      clearInterval(timer);
      timer = null;
    }

    // Keep dots in sync when people swipe.
    var raf = 0;
    track.addEventListener('scroll', function () {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(function () {
        var i = Math.round(track.scrollLeft / track.clientWidth);
        if (i !== index && i >= 0 && i < slides.length) { index = i; mark(); }
      });
    }, { passive: true });

    root.querySelectorAll('.slider-btn[data-dir]').forEach(function (b) {
      b.addEventListener('click', function () { go(index + Number(b.getAttribute('data-dir'))); stop(true); });
    });
    pauseBtn.addEventListener('click', function () {
      if (userPaused) {
        userPaused = false; pauseBtn.setAttribute('aria-pressed', 'false'); pauseBtn.setAttribute('aria-label', 'Pause'); pauseBtn.textContent = '\u275A\u275A';
        start();
      } else stop(true);
    });
    track.addEventListener('keydown', function (e) {
      if (e.key === 'ArrowRight') { go(index + 1); stop(true); }
      if (e.key === 'ArrowLeft') { go(index - 1); stop(true); }
    });
    root.addEventListener('mouseenter', function () { hovering = true; stop(false); });
    root.addEventListener('mouseleave', function () { hovering = false; start(); });
    root.addEventListener('focusin', function () { hovering = true; stop(false); });
    root.addEventListener('focusout', function () { hovering = false; start(); });
    track.addEventListener('touchstart', function () { stop(true); }, { passive: true });
    document.addEventListener('visibilitychange', start);
    if ('IntersectionObserver' in window) {
      new IntersectionObserver(function (e) { visible = e[0].isIntersecting; start(); }, { threshold: 0.4 }).observe(root);
    }
    if (reduced) { pauseBtn.setAttribute('aria-pressed', 'true'); pauseBtn.setAttribute('aria-label', 'Play'); pauseBtn.textContent = '\u25B6'; }
    mark();
    start();
  });
})();
