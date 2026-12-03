// "Why you need OffgridSure now" slideshow. Slides crossfade in place (stacked, so the box never jumps
// between slides of different length) and each one stays up just long enough to read it: about
// 250 words a minute plus 1.5 s, kept between 4 and 9 s. It pauses while people hover, focus or touch it,
// stops for good on any manual control, and never auto-advances for people who prefer reduced motion.
// No libraries, no tracking.
(function () {
  'use strict';
  var WPM = 250, EXTRA_MS = 1500, MIN_MS = 4000, MAX_MS = 9000;

  // Reading time for one slide, from the text it shows right now (so it follows the language switch).
  function dwell(slide) {
    var words = (slide.textContent || '').split(/\s+/).filter(function (w) { return /[0-9A-Za-z\u00C0-\u024F]/.test(w); }).length;
    return Math.min(MAX_MS, Math.max(MIN_MS, Math.round((words / WPM) * 60000 + EXTRA_MS)));
  }

  document.querySelectorAll('.slider').forEach(function (root) {
    var track = root.querySelector('.slides');
    var slides = Array.prototype.slice.call(track.querySelectorAll('.slide'));
    var dots = root.querySelector('.dots');
    var pauseBtn = root.querySelector('.slider-pause');
    var bar = root.querySelector('.slider-progress span');
    var motion = window.matchMedia('(prefers-reduced-motion: reduce)');

    var index = 0;
    var userPaused = motion.matches; // reduced motion: start stopped, the visitor can press play
    var hover = false, focus = false, touching = false, visible = true;
    var timer = null, remaining = 0, startedAt = 0;

    // Screen-reader labels in the page's language (i18n.js sets <html lang>; relabel when it changes).
    var WORDS = {
      en: { dot: 'Slide {i} of {n}', of: '{i} of {n}', prev: 'Previous slide', next: 'Next slide', choose: 'Choose a slide',
        pause: 'Pause slideshow', play: 'Play slideshow', carousel: 'carousel', slide: 'slide' },
      fr: { dot: 'Diapositive {i} sur {n}', of: '{i} sur {n}', prev: 'Diapositive précédente', next: 'Diapositive suivante',
        choose: 'Choisir une diapositive', pause: 'Mettre en pause le diaporama', play: 'Lancer le diaporama', carousel: 'carrousel', slide: 'diapositive' },
    };
    function w(key, i) {
      var d = WORDS[document.documentElement.lang === 'fr' ? 'fr' : 'en'];
      return d[key].replace('{i}', String(i + 1)).replace('{n}', String(slides.length));
    }
    function relabel() {
      root.setAttribute('aria-roledescription', w('carousel'));
      root.querySelector('.slider-btn[data-dir="-1"]').setAttribute('aria-label', w('prev'));
      root.querySelector('.slider-btn[data-dir="1"]').setAttribute('aria-label', w('next'));
      dots.setAttribute('aria-label', w('choose'));
      Array.prototype.forEach.call(dots.children, function (b, i) { b.setAttribute('aria-label', w('dot', i)); });
      slides.forEach(function (s, i) { s.setAttribute('aria-roledescription', w('slide')); s.setAttribute('aria-label', w('of', i)); });
      pauseBtn.setAttribute('aria-label', userPaused ? w('play') : w('pause'));
    }

    slides.forEach(function (s, i) {
      var b = document.createElement('button');
      b.type = 'button';
      b.addEventListener('click', function () { pauseByUser(); show(i); });
      dots.appendChild(b);
    });

    function running() { return !userPaused && !hover && !focus && !touching && visible && !document.hidden; }

    // Start or freeze the countdown (and its progress bar) to match the current state.
    function sync() {
      var run = running();
      if (run && !timer) {
        startedAt = Date.now();
        timer = setTimeout(function () { timer = null; show(index + 1); }, remaining);
      } else if (!run && timer) {
        clearTimeout(timer);
        timer = null;
        remaining = Math.max(0, remaining - (Date.now() - startedAt));
      }
      bar.style.animationPlayState = run ? 'running' : 'paused';
      root.classList.toggle('is-stopped', userPaused);
      track.setAttribute('aria-live', userPaused ? 'polite' : 'off');
    }

    function show(i) {
      var next = (i + slides.length) % slides.length;
      track.setAttribute('data-dir', i < index ? 'back' : 'fwd'); // slide in from the side we're heading to
      slides.forEach(function (s, k) {
        var on = k === next;
        s.classList.toggle('is-active', on);
        s.classList.toggle('is-leaving', k === index && !on);
        s.setAttribute('aria-hidden', on ? 'false' : 'true');
        if (on) s.removeAttribute('inert'); else s.setAttribute('inert', '');
      });
      Array.prototype.forEach.call(dots.children, function (d, k) {
        if (k === next) d.setAttribute('aria-current', 'true'); else d.removeAttribute('aria-current');
      });
      index = next;
      // Fresh countdown for this slide; the bar fills over exactly that time.
      clearTimeout(timer);
      timer = null;
      remaining = dwell(slides[index]);
      root.style.setProperty('--dwell', remaining + 'ms');
      bar.style.animation = 'none';
      void bar.offsetWidth; // restart the CSS animation
      bar.style.animation = '';
      sync();
    }

    function pauseByUser() {
      userPaused = true;
      pauseBtn.setAttribute('aria-pressed', 'true');
      pauseBtn.setAttribute('aria-label', w('play'));
      pauseBtn.textContent = '▶';
      sync();
    }

    root.querySelectorAll('.slider-btn[data-dir]').forEach(function (b) {
      b.addEventListener('click', function () { pauseByUser(); show(index + Number(b.getAttribute('data-dir'))); });
    });
    pauseBtn.addEventListener('click', function () {
      if (!userPaused) { pauseByUser(); return; }
      userPaused = false;
      pauseBtn.setAttribute('aria-pressed', 'false');
      pauseBtn.setAttribute('aria-label', w('pause'));
      pauseBtn.textContent = '❚❚';
      show(index); // restart the current slide's reading time from the top
    });
    track.addEventListener('keydown', function (e) {
      if (e.key === 'ArrowRight') { e.preventDefault(); pauseByUser(); show(index + 1); }
      if (e.key === 'ArrowLeft') { e.preventDefault(); pauseByUser(); show(index - 1); }
    });

    // People reading it: hold the countdown, then carry on where it was.
    root.addEventListener('mouseenter', function () { hover = true; sync(); });
    root.addEventListener('mouseleave', function () { hover = false; sync(); });
    root.addEventListener('focusin', function () { focus = true; sync(); });
    root.addEventListener('focusout', function (e) { if (!root.contains(e.relatedTarget)) { focus = false; sync(); } });

    // Swipe on phones. Touching the slideshow stops autoplay, as before; a horizontal swipe changes slide.
    var x0 = 0, y0 = 0;
    track.addEventListener('touchstart', function (e) {
      x0 = e.touches[0].clientX; y0 = e.touches[0].clientY;
      touching = true;
      pauseByUser();
    }, { passive: true });
    track.addEventListener('touchend', function (e) {
      touching = false;
      var t = e.changedTouches[0];
      var dx = t.clientX - x0, dy = t.clientY - y0;
      if (Math.abs(dx) > 40 && Math.abs(dx) > Math.abs(dy) * 1.2) show(index + (dx < 0 ? 1 : -1));
      else sync();
    }, { passive: true });
    track.addEventListener('touchcancel', function () { touching = false; sync(); }, { passive: true });

    document.addEventListener('visibilitychange', sync);
    if ('IntersectionObserver' in window) {
      new IntersectionObserver(function (e) { visible = e[0].isIntersecting; sync(); }, { threshold: 0.4 }).observe(root);
    }
    var onMotion = function () { if (motion.matches) pauseByUser(); };
    if (motion.addEventListener) motion.addEventListener('change', onMotion);

    if (userPaused) { pauseBtn.setAttribute('aria-pressed', 'true'); pauseBtn.setAttribute('aria-label', w('play')); pauseBtn.textContent = '▶'; }
    relabel();
    new MutationObserver(relabel).observe(document.documentElement, { attributes: true, attributeFilter: ['lang'] });
    root.classList.add('is-ready');
    show(0);
  });
})();
