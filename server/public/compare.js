// "The signal drops. What still works?" — homepage comparison animation.
// Without JS (or with reduced motion) the table simply shows its final state.
// With JS, when the box scrolls into view: the signal bars fall to "No service",
// then row by row the Google Maps cell greys out and the OffgridSure cell lights up.
(function () {
  'use strict';
  var box = document.querySelector('.vs-box');
  if (!box) return;
  var reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (reduce || !('IntersectionObserver' in window)) return; // static final state

  var rows = box.querySelectorAll('tbody tr');
  var replay = box.querySelector('.vs-replay');
  var timers = [];

  /** Puts the box back to "signal on", every row still unresolved. */
  function reset() {
    timers.forEach(clearTimeout);
    timers = [];
    box.setAttribute('data-state', 'on');
    for (var i = 0; i < rows.length; i++) rows[i].classList.remove('is-shown');
  }

  /** Plays the sequence: signal drops, then each row resolves in turn. */
  function play() {
    reset();
    if (replay) replay.hidden = true;
    timers.push(setTimeout(function () { box.setAttribute('data-state', 'dropping'); }, 500));
    timers.push(setTimeout(function () { box.setAttribute('data-state', 'off'); }, 1500));
    for (var i = 0; i < rows.length; i++) {
      (function (row, n) {
        timers.push(setTimeout(function () { row.classList.add('is-shown'); }, 1900 + n * 380));
      })(rows[i], i);
    }
    timers.push(setTimeout(function () { if (replay) replay.hidden = false; }, 1900 + rows.length * 380 + 400));
  }

  box.classList.add('is-animated');
  reset();
  var io = new IntersectionObserver(function (entries) {
    if (entries[0].isIntersecting) { io.disconnect(); play(); }
  }, { threshold: 0.35 });
  io.observe(box);
  if (replay) replay.addEventListener('click', play);
})();
