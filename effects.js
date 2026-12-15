/*
 * Sayt effektlari: qor animatsiyasi va skrollda paydo bo'ladigan animatsiyalar.
 * Yengil ishlashi uchun: oldindan chizilgan parchalar, faqat transform/opacity,
 * yashirin tabda to'xtash, kam sonli parcha va "kamroq harakat" sozlamasini hurmat qilish.
 * O'chirish uchun: SNOW_ENABLED = false
 */
(function () {
  'use strict';
  if (window.__siteEffects) return;
  window.__siteEffects = true;

  var SNOW_ENABLED = true;
  var reduceMotion = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  var isSmall = window.innerWidth < 768;

  /* ---------- CSS (faqat bu yerda, alohida fayl kerak emas) ---------- */
  var style = document.createElement('style');
  style.textContent =
    '#snow-canvas{position:fixed;inset:0;width:100%;height:100%;pointer-events:none;z-index:8000}' +
    '.fx-reveal{opacity:0;transform:translate3d(0,22px,0);transition:opacity .7s ease,transform .7s cubic-bezier(.2,.7,.2,1)}' +
    '.fx-reveal.fx-in{opacity:1;transform:none}' +
    '@media (prefers-reduced-motion: reduce){.fx-reveal{opacity:1;transform:none;transition:none}}';
  document.head.appendChild(style);

  /* ---------- SKROLL ANIMATSIYASI ---------- */
  var REVEAL_SELECTOR = 'section, .news-card-new, .news-side-card, .news-video-card';

  function setupReveal() {
    if (reduceMotion || !('IntersectionObserver' in window)) return;

    var io = new IntersectionObserver(function (entries) {
      entries.forEach(function (entry) {
        if (entry.isIntersecting) {
          entry.target.classList.add('fx-in');
          io.unobserve(entry.target);
        }
      });
    }, { threshold: 0.12, rootMargin: '0px 0px -40px 0px' });

    function track(root) {
      (root.querySelectorAll ? root.querySelectorAll(REVEAL_SELECTOR) : []).forEach(function (el) {
        if (el.dataset.fxTracked) return;
        el.dataset.fxTracked = '1';
        el.classList.add('fx-reveal');
        io.observe(el);
      });
    }

    track(document);

    // Keyin API orqali qo'shiladigan yangiliklar kartalari uchun
    var pending = null;
    new MutationObserver(function () {
      clearTimeout(pending);
      pending = setTimeout(function () { track(document); }, 120);
    }).observe(document.body, { childList: true, subtree: true });
  }

  /* ---------- QOR ANIMATSIYASI ---------- */
  // Parcha: avval to'qroq ko'k kontur (oq fonda ko'rinishi uchun), keyin oq ichki chiziq
  function makeSprite(size, dpr) {
    var c = document.createElement('canvas');
    var px = Math.round(size * dpr);
    c.width = px;
    c.height = px;
    var g = c.getContext('2d');
    g.scale(dpr, dpr);
    var cx = size / 2, cy = size / 2, len = size / 2 - 1.5;

    function arms(color, width) {
      g.strokeStyle = color;
      g.lineWidth = width;
      g.lineCap = 'round';
      for (var i = 0; i < 6; i++) {
        var a = (Math.PI / 3) * i;
        g.beginPath();
        g.moveTo(cx, cy);
        g.lineTo(cx + Math.cos(a) * len, cy + Math.sin(a) * len);
        g.stroke();
        var bx = cx + Math.cos(a) * len * 0.55, by = cy + Math.sin(a) * len * 0.55;
        [-0.6, 0.6].forEach(function (d) {
          var ba = a + d;
          g.beginPath();
          g.moveTo(bx, by);
          g.lineTo(bx + Math.cos(ba) * len * 0.3, by + Math.sin(ba) * len * 0.3);
          g.stroke();
        });
      }
    }

    arms('rgba(30,80,140,0.45)', Math.max(1.6, size / 9));
    arms('rgba(255,255,255,0.98)', Math.max(0.9, size / 15));
    return c;
  }

  function setupSnow() {
    if (!SNOW_ENABLED || reduceMotion) return;

    var canvas = document.createElement('canvas');
    canvas.id = 'snow-canvas';
    document.body.appendChild(canvas);
    var ctx = canvas.getContext('2d');

    var dpr = Math.min(window.devicePixelRatio || 1, 1.5);
    var w = 0, h = 0, flakes = [], sprites = [], running = false, last = 0, t0 = 0;

    // 3 xil o'lcham - oldindan chizilgan, har kadrda qayta chizilmaydi
    sprites = [makeSprite(12, dpr), makeSprite(18, dpr), makeSprite(26, dpr)];

    function count() {
      var n = Math.round((window.innerWidth * window.innerHeight) / 26000);
      return Math.max(isSmall ? 14 : 20, Math.min(isSmall ? 24 : 50, n));
    }

    function resize() {
      w = window.innerWidth;
      h = window.innerHeight;
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    }

    function spawn(f, randomY) {
      f.x = Math.random() * w;
      f.y = randomY ? Math.random() * h : -20 - Math.random() * 60;
      f.size = Math.floor(Math.random() * 3); // sprite indeksi
      f.speed = 22 + Math.random() * 30;      // px/sekund
      f.sway = 8 + Math.random() * 14;        // chayqalish amplitudasi
      f.freq = 0.4 + Math.random() * 0.6;
      f.phase = Math.random() * Math.PI * 2;
      f.spin = (Math.random() - 0.5) * 0.6;   // rad/sekund
      f.angle = Math.random() * Math.PI * 2;
      f.alpha = 0.7 + Math.random() * 0.3;
    }

    function build() {
      resize();
      flakes = [];
      var n = count();
      for (var i = 0; i < n; i++) {
        var f = {};
        spawn(f, true);
        flakes.push(f);
      }
    }

    function frame(now) {
      if (!running) return;
      if (!last) last = now;
      var dt = Math.min((now - last) / 1000, 0.05); // uzilishdan keyin sakramasin
      last = now;
      t0 += dt;

      ctx.clearRect(0, 0, w, h);
      for (var i = 0; i < flakes.length; i++) {
        var f = flakes[i];
        f.y += f.speed * dt;
        f.angle += f.spin * dt;
        var x = f.x + Math.sin(t0 * f.freq + f.phase) * f.sway;

        if (f.y > h + 30) spawn(f, false);

        var s = sprites[f.size];
        var half = s.width / (2 * dpr);
        ctx.globalAlpha = f.alpha;
        ctx.save();
        ctx.translate(x, f.y);
        ctx.rotate(f.angle);
        ctx.drawImage(s, -half, -half, half * 2, half * 2);
        ctx.restore();
      }
      ctx.globalAlpha = 1;
      requestAnimationFrame(frame);
    }

    function start() {
      if (running) return;
      running = true;
      last = 0;
      requestAnimationFrame(frame);
    }
    function stop() { running = false; }

    var rt = null;
    window.addEventListener('resize', function () {
      clearTimeout(rt);
      rt = setTimeout(build, 200);
    });

    document.addEventListener('visibilitychange', function () {
      if (document.hidden) stop(); else start();
    });

    build();
    start();
  }

  function init() {
    setupReveal();
    setupSnow();
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
