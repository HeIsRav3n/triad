/* TRIAD motion layer: glitter particles, pointer-follow light,
   in-view gating and SPA re-scanning. Companion to motion.css.
   Load with defer after app.js; it also auto-runs on DOMContentLoaded.
   Public surface: window.TriadMotion = { init, scan, destroy,
   pageTransition, setPaused }. Safe to load twice: init is idempotent. */
(function (global) {
  'use strict';

  var GLITTER_HOSTS = '.hero, .verdictHero, [data-motion-glitter]';
  var TRACKED = '.hero, .verdictHero, .card, .gauge, .motion-sweep, ' +
    '.motion-border, .motion-trail, .motion-hover';
  var HOVER_HOSTS = '.card, .hero, .verdictHero, .motion-hover';

  var state = {
    started: false,
    paused: (() => { try { return global.localStorage?.getItem('triadMotion') === 'off'; } catch { return false; } })(),
    systems: new Map(),     // host element -> glitter system
    tracked: new Set(),     // elements under IntersectionObserver
    observer: null,
    mutationObserver: null,
    themeObserver: null,
    resizeObserver: null,
    scanTimer: 0,
    pointerFrame: 0,
    pointerEvent: null,
    reducedMotion: null,
    finePointer: null,
    onVisibility: null,
    onPointerMove: null,
    onMotionChange: null,
    onResize: null
  };

  /* ---- Environment guards ------------------------------------------- */

  function prefersReducedMotion() {
    return !!(state.reducedMotion && state.reducedMotion.matches);
  }

  function saveData() {
    var conn = global.navigator && global.navigator.connection;
    if (!conn) return false;
    if (conn.saveData) return true;
    return conn.effectiveType === 'slow-2g' || conn.effectiveType === '2g';
  }

  function smallScreen() {
    return global.innerWidth <= 640;
  }

  function glitterAllowed() {
    return !prefersReducedMotion() && !saveData() &&
      typeof document !== 'undefined' &&
      !!document.createElement('canvas').getContext;
  }

  function particleBudget(host) {
    var area = Math.max(1, host.clientWidth * host.clientHeight);
    var byArea = Math.round(area / 16000);
    var cap = smallScreen() ? 18 : 64;
    var cores = (global.navigator && global.navigator.hardwareConcurrency) || 4;
    if (cores <= 2) cap = Math.min(cap, 24);
    return Math.max(6, Math.min(cap, byArea));
  }

  function palette() {
    var light = document.documentElement.getAttribute('data-theme') === 'light';
    return light
      ? ['37,99,235', '124,58,237', '5,150,105', '59,130,246']
      : ['255,255,255', '127,176,255', '196,181,253', '110,231,183'];
  }

  function baseAlpha() {
    return document.documentElement.getAttribute('data-theme') === 'light'
      ? 0.5 : 0.85;
  }

  /* ---- Glitter system ------------------------------------------------ */

  function makeParticle(w, h, colors, seedAnywhere) {
    return {
      x: Math.random() * w,
      y: seedAnywhere ? Math.random() * h : h + 6,
      r: 0.7 + Math.random() * 1.7,          // core radius, css px
      star: Math.random() < 0.34,            // some are 4-point sparkles
      vy: -(4 + Math.random() * 11),         // slow rise, px per second
      sway: 6 + Math.random() * 14,          // horizontal drift amplitude
      swaySpeed: 0.25 + Math.random() * 0.7,
      phase: Math.random() * Math.PI * 2,
      twinkleSpeed: 0.7 + Math.random() * 1.9,
      color: colors[(Math.random() * colors.length) | 0]
    };
  }

  function sizeCanvas(sys) {
    var host = sys.host;
    var w = host.clientWidth;
    var h = host.clientHeight;
    if (!w || !h) return false;
    var dpr = Math.min(global.devicePixelRatio || 1, smallScreen() ? 1 : 1.25);
    sys.w = w;
    sys.h = h;
    sys.dpr = dpr;
    sys.canvas.width = Math.round(w * dpr);
    sys.canvas.height = Math.round(h * dpr);
    return true;
  }

  function drawParticle(ctx, p, t, alpha) {
    var twinkle = 0.5 + 0.5 * Math.sin(t * p.twinkleSpeed + p.phase);
    var a = alpha * (0.18 + 0.82 * twinkle * twinkle);
    if (a <= 0.01) return;
    var x = p.x + Math.sin(t * p.swaySpeed + p.phase) * p.sway * 0.35;
    ctx.fillStyle = 'rgba(' + p.color + ',' + a.toFixed(3) + ')';
    if (p.star) {
      var s = p.r * (2.6 + 2.2 * twinkle);
      ctx.beginPath();
      ctx.moveTo(x, p.y - s);
      ctx.quadraticCurveTo(x, p.y, x + s, p.y);
      ctx.quadraticCurveTo(x, p.y, x, p.y + s);
      ctx.quadraticCurveTo(x, p.y, x - s, p.y);
      ctx.quadraticCurveTo(x, p.y, x, p.y - s);
      ctx.fill();
    } else {
      ctx.beginPath();
      ctx.arc(x, p.y, p.r * (0.7 + 0.5 * twinkle), 0, Math.PI * 2);
      ctx.fill();
    }
  }

  function step(sys, now) {
    sys.frame = 0;
    if (!sys.running) return;
    // 30fps is plenty for slow glitter and halves canvas work.
    if (sys.lastDraw && now - sys.lastDraw < 33) {
      sys.frame = global.requestAnimationFrame(function (n) { step(sys, n); });
      return;
    }
    sys.lastDraw = now;
    var dt = Math.min(0.05, (now - sys.last) / 1000 || 0.016);
    sys.last = now;
    var ctx = sys.ctx;
    ctx.setTransform(sys.dpr, 0, 0, sys.dpr, 0, 0);
    ctx.clearRect(0, 0, sys.w, sys.h);
    var t = now / 1000;
    var alpha = baseAlpha();
    for (var i = 0; i < sys.particles.length; i++) {
      var p = sys.particles[i];
      p.y += p.vy * dt;
      if (p.y < -8) {
        sys.particles[i] = makeParticle(sys.w, sys.h, sys.colors, false);
        p = sys.particles[i];
      }
      drawParticle(ctx, p, t, alpha);
    }
    sys.frame = global.requestAnimationFrame(function (n) { step(sys, n); });
  }

  function startSystem(sys) {
    if (sys.running || state.paused || document.hidden ||
        prefersReducedMotion() || !sys.inView) return;
    if (!sizeCanvas(sys)) return;
    sys.running = true;
    sys.last = global.performance ? global.performance.now() : Date.now();
    sys.frame = global.requestAnimationFrame(function (n) { step(sys, n); });
  }

  function stopSystem(sys) {
    sys.running = false;
    if (sys.frame) global.cancelAnimationFrame(sys.frame);
    sys.frame = 0;
    if (sys.ctx) {
      sys.ctx.setTransform(1, 0, 0, 1, 0, 0);
      sys.ctx.clearRect(0, 0, sys.canvas.width, sys.canvas.height);
    }
  }

  function createSystem(host) {
    var canvas = document.createElement('canvas');
    canvas.className = 'motion-glitter';
    canvas.setAttribute('aria-hidden', 'true');
    canvas.setAttribute('data-motion-owned', '1');
    host.appendChild(canvas);
    var sys = {
      host: host,
      canvas: canvas,
      ctx: canvas.getContext('2d'),
      particles: [],
      colors: palette(),
      w: 0, h: 0, dpr: 1,
      frame: 0, last: 0,
      running: false,
      /* Host may already be tracked and in view (for example glitter
         becoming allowed after a reduced-motion change), in which case
         no fresh IntersectionObserver entry will arrive. */
      inView: host.classList.contains('motion-inview') || !state.observer
    };
    if (sizeCanvas(sys)) {
      var count = particleBudget(host);
      for (var i = 0; i < count; i++) {
        sys.particles.push(makeParticle(sys.w, sys.h, sys.colors, true));
      }
    }
    state.systems.set(host, sys);
    if (state.resizeObserver) state.resizeObserver.observe(host);
    return sys;
  }

  function destroySystem(host) {
    var sys = state.systems.get(host);
    if (!sys) return;
    stopSystem(sys);
    if (state.resizeObserver) state.resizeObserver.unobserve(host);
    if (sys.canvas.parentNode) sys.canvas.parentNode.removeChild(sys.canvas);
    state.systems.delete(host);
  }

  function refreshParticles(sys) {
    sys.colors = palette();
    if (!sizeCanvas(sys)) return;
    var count = particleBudget(sys.host);
    while (sys.particles.length > count) sys.particles.pop();
    while (sys.particles.length < count) {
      sys.particles.push(makeParticle(sys.w, sys.h, sys.colors, true));
    }
    for (var i = 0; i < sys.particles.length; i++) {
      var p = sys.particles[i];
      p.color = sys.colors[(Math.random() * sys.colors.length) | 0];
      if (p.x > sys.w) p.x = Math.random() * sys.w;
      if (p.y > sys.h) p.y = Math.random() * sys.h;
    }
  }

  /* ---- Scanning ------------------------------------------------------ */

  function scan() {
    if (typeof document === 'undefined') return;
    var i, el;

    /* Prune hosts the SPA has removed. */
    state.systems.forEach(function (sys, host) {
      if (!host.isConnected) destroySystem(host);
    });
    state.tracked.forEach(function (node) {
      if (!node.isConnected) {
        if (state.observer) state.observer.unobserve(node);
        state.tracked.delete(node);
      }
    });

    /* Track sweep/glow hosts for in-view gating, stagger card sweeps
       so a grid of cards does not flash in unison. */
    var tracked = document.querySelectorAll(TRACKED);
    var cardIndex = 0;
    for (i = 0; i < tracked.length; i++) {
      el = tracked[i];
      if (el.classList.contains('card') || el.classList.contains('motion-border')) {
        if (!el.style.getPropertyValue('--motion-delay')) {
          el.style.setProperty('--motion-delay',
            ((cardIndex % 6) * 1.35).toFixed(2) + 's');
        }
        cardIndex++;
      }
      if (!state.tracked.has(el)) {
        state.tracked.add(el);
        if (state.observer) state.observer.observe(el);
        else el.classList.add('motion-inview');
      }
    }

    /* Glitter hosts. */
    if (glitterAllowed()) {
      var hosts = document.querySelectorAll(GLITTER_HOSTS);
      for (i = 0; i < hosts.length; i++) {
        el = hosts[i];
        if (el.getAttribute('data-motion-glitter') === 'off') continue;
        if (!state.systems.has(el)) startSystem(createSystem(el));
      }
    } else {
      state.systems.forEach(function (sys, host) { destroySystem(host); });
    }

    /* Logo bloom, once per brand element. */
    var brands = document.querySelectorAll(
      '.brand, .mobilebrand, .motion-logo-glow');
    for (i = 0; i < brands.length; i++) {
      el = brands[i];
      if (!el.dataset.motionLogoSeen) {
        el.dataset.motionLogoSeen = '1';
        if (!prefersReducedMotion()) el.classList.add('motion-logo-in');
      }
    }
  }

  function scheduleScan() {
    if (state.scanTimer) global.clearTimeout(state.scanTimer);
    state.scanTimer = global.setTimeout(function () {
      state.scanTimer = 0;
      scan();
    }, 120);
  }

  /* ---- Page transition hook ------------------------------------------ */

  var lastTransitionAt = 0;
  function pageTransition(el) {
    var view = el || document.getElementById('view') ||
      document.querySelector('.view');
    if (!view || prefersReducedMotion()) return;
    /* A render that appends children in several steps is one page
       change, not several transitions. */
    var now = Date.now();
    if (!el && now - lastTransitionAt < 450) return;
    lastTransitionAt = now;
    view.classList.remove('motion-page-enter');
    /* Restart the animation even if the class was already present. */
    void view.offsetWidth;
    view.classList.add('motion-page-enter');
    view.addEventListener('animationend', function handler() {
      view.classList.remove('motion-page-enter');
      view.removeEventListener('animationend', handler);
    });
  }

  /* ---- Observers and listeners --------------------------------------- */

  function onIntersect(entries) {
    entries.forEach(function (entry) {
      var el = entry.target;
      var inView = entry.isIntersecting;
      el.classList.toggle('motion-inview', inView);
      el.classList.toggle('motion-offscreen', !inView);
      var sys = state.systems.get(el);
      if (sys) {
        sys.inView = inView;
        if (inView) startSystem(sys);
        else stopSystem(sys);
      }
    });
  }

  function onMutations(mutations) {
    var relevant = false;
    var viewChanged = false;
    for (var i = 0; i < mutations.length; i++) {
      var m = mutations[i];
      if (m.target && m.target.id === 'view') viewChanged = true;
      /* Element nodes only: live text updates inside the view must
         not trigger a re-scan on every tick. */
      var nodes = m.addedNodes;
      for (var j = 0; j < nodes.length; j++) {
        var node = nodes[j];
        if (node.nodeType !== 1) continue;
        /* Ignore our own glitter canvases to avoid a scan loop. */
        if (node.getAttribute && node.getAttribute('data-motion-owned')) {
          continue;
        }
        relevant = true;
      }
      for (var k = 0; k < m.removedNodes.length; k++) {
        if (m.removedNodes[k].nodeType === 1) relevant = true;
      }
    }
    if (viewChanged) pageTransition();
    if (relevant) scheduleScan();
  }

  function applyPaused() {
    var paused = state.paused || document.hidden;
    document.documentElement.classList.toggle('motion-paused', paused);
    state.systems.forEach(function (sys) {
      if (paused) stopSystem(sys);
      else startSystem(sys);
    });
  }

  function setPaused(value) {
    state.paused = !!value;
    applyPaused();
  }

  function onPointerMove(event) {
    if (!state.finePointer || !state.finePointer.matches) return;
    state.pointerEvent = event;
    if (state.pointerFrame) return;
    state.pointerFrame = global.requestAnimationFrame(function () {
      state.pointerFrame = 0;
      var e = state.pointerEvent;
      if (!e || !e.target || !e.target.closest) return;
      var host = e.target.closest(HOVER_HOSTS);
      if (!host) return;
      var rect = host.getBoundingClientRect();
      host.style.setProperty('--mx', (e.clientX - rect.left).toFixed(1) + 'px');
      host.style.setProperty('--my', (e.clientY - rect.top).toFixed(1) + 'px');
    });
  }

  /* ---- Lifecycle ------------------------------------------------------ */

  function init() {
    if (state.started || typeof document === 'undefined') return api;
    state.started = true;

    state.reducedMotion = global.matchMedia('(prefers-reduced-motion: reduce)');
    state.finePointer = global.matchMedia('(hover: hover) and (pointer: fine)');

    if ('IntersectionObserver' in global) {
      state.observer = new global.IntersectionObserver(onIntersect, {
        rootMargin: '80px 0px',
        threshold: 0.04
      });
    }
    if ('ResizeObserver' in global) {
      state.resizeObserver = new global.ResizeObserver(function (entries) {
        entries.forEach(function (entry) {
          var sys = state.systems.get(entry.target);
          if (sys) refreshParticles(sys);
        });
      });
    }
    if ('MutationObserver' in global && document.body) {
      state.mutationObserver = new global.MutationObserver(onMutations);
      state.mutationObserver.observe(document.body, {
        childList: true,
        subtree: true
      });
      /* Theme flips recolour the glitter in place. */
      state.themeObserver = new global.MutationObserver(function () {
        state.systems.forEach(refreshParticles);
      });
      state.themeObserver.observe(document.documentElement, {
        attributes: true,
        attributeFilter: ['data-theme']
      });
    }

    state.onVisibility = applyPaused;
    document.addEventListener('visibilitychange', state.onVisibility);

    state.onPointerMove = onPointerMove;
    document.addEventListener('pointermove', state.onPointerMove,
      { passive: true });

    state.onMotionChange = function () { scan(); applyPaused(); };
    if (state.reducedMotion.addEventListener) {
      state.reducedMotion.addEventListener('change', state.onMotionChange);
    }

    var resizeTimer = 0;
    state.onResize = function () {
      global.clearTimeout(resizeTimer);
      resizeTimer = global.setTimeout(function () {
        state.systems.forEach(refreshParticles);
      }, 180);
    };
    global.addEventListener('resize', state.onResize, { passive: true });

    scan();
    applyPaused();
    return api;
  }

  function destroy() {
    if (!state.started) return;
    state.started = false;
    if (state.observer) state.observer.disconnect();
    if (state.mutationObserver) state.mutationObserver.disconnect();
    if (state.themeObserver) state.themeObserver.disconnect();
    if (state.resizeObserver) state.resizeObserver.disconnect();
    state.observer = state.mutationObserver = null;
    state.themeObserver = state.resizeObserver = null;
    document.removeEventListener('visibilitychange', state.onVisibility);
    document.removeEventListener('pointermove', state.onPointerMove);
    global.removeEventListener('resize', state.onResize);
    if (state.reducedMotion && state.reducedMotion.removeEventListener) {
      state.reducedMotion.removeEventListener('change', state.onMotionChange);
    }
    if (state.scanTimer) global.clearTimeout(state.scanTimer);
    if (state.pointerFrame) global.cancelAnimationFrame(state.pointerFrame);
    var hosts = [];
    state.systems.forEach(function (sys, host) { hosts.push(host); });
    hosts.forEach(destroySystem);
    state.tracked.forEach(function (el) {
      el.classList.remove('motion-inview', 'motion-offscreen');
    });
    state.tracked.clear();
    document.documentElement.classList.remove('motion-paused');
  }

  var api = {
    init: init,
    scan: scan,
    destroy: destroy,
    pageTransition: pageTransition,
    setPaused: setPaused
  };

  global.TriadMotion = api;
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }

  if (typeof document !== 'undefined') {
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', init, { once: true });
    } else {
      init();
    }
  }
})(typeof window !== 'undefined' ? window : globalThis);
