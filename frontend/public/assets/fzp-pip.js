/**
 * FieldZenPro Floating Picture-in-Picture (PiP) Interactive Product Video Walkthrough
 * Zero-CLS, Zero-LCP impact (lazy-mounted via requestIdleCallback in isolated Shadow DOM).
 */
(function () {
  'use strict';
  if (typeof window === 'undefined' || window.__fzpPipLoaded) return;
  window.__fzpPipLoaded = true;

  if (sessionStorage.getItem('fzp_pip_dismissed') === '1') return;

  var CHAPTERS = [
    {
      id: 0,
      badge: '1 / 4  WEEKLY DISPATCH BOARD',
      title: 'Drag, hover & sequence Mon\u2013Fri',
      caption: 'Hover a stop, drag it onto a day, reorder with one click, then hit Build Week to route the rest.',
      duration: 6500
    },
    {
      id: 1,
      badge: '2 / 4  50+ CREW TRUCK MODE',
      title: 'Sunlight-clear Truck Simple View',
      caption: 'Giant buttons built for veteran techs in the cab: 1-tap Check-In, Checklist, Photo & Invoice.',
      duration: 6500
    },
    {
      id: 2,
      badge: '3 / 4  MUSE AI COPILOT',
      title: 'Dispatch & schedule by command',
      caption: 'Tell Muse: "Assign morning HVAC repairs to Mike" or "Schedule parts-ready jobs for Monday."',
      duration: 6500
    },
    {
      id: 3,
      badge: '4 / 4  CUSTOM WORKFLOW',
      title: 'Tailored to how YOUR shop runs',
      caption: 'Custom fields, trade checklists & modules configured around your exact workflow from $49.99/mo.',
      duration: 6500
    }
  ];

  function mountPipPlayer() {
    if (document.getElementById('fzp-pip-host')) return;

    var isMobile = window.innerWidth < 580;
    var host = document.createElement('div');
    host.id = 'fzp-pip-host';
    host.setAttribute('aria-label', 'FieldZenPro Product Video Tour');
    document.body.appendChild(host);

    var shadow = host.attachShadow({ mode: 'open' });

    var style = document.createElement('style');
    style.textContent = [
      ':host { all: initial; font-family: Inter, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; }',
      '.pip-wrap { position: fixed; right: 18px; bottom: 18px; z-index: 2147483000; width: 312px; background: #FFFFFF; border: 1px solid #CBD5E1; border-radius: 16px; box-shadow: 0 18px 42px rgba(15,23,42,0.18), 0 4px 12px rgba(15,23,42,0.08); overflow: hidden; color: #0F172A; transition: transform 0.22s ease, opacity 0.22s ease; }',
      '.pip-wrap.hidden { display: none; }',
      '.pip-pill { position: fixed; right: 16px; bottom: 16px; z-index: 2147483000; display: none; align-items: center; gap: 10px; background: #1E3A8A; color: #FFFFFF; border: 1px solid #1E40AF; border-radius: 999px; padding: 10px 16px; font-size: 13px; font-weight: 700; cursor: pointer; box-shadow: 0 12px 28px rgba(30,58,138,0.28); }',
      '.pip-pill.active { display: inline-flex; }',
      '.pip-pill-dot { width: 9px; height: 9px; border-radius: 50%; background: #F97316; box-shadow: 0 0 0 3px rgba(249,115,22,0.28); }',
      '.pip-top { display: flex; align-items: center; justify-content: space-between; padding: 8px 11px; background: #F8FAFC; border-bottom: 1px solid #E2E8F0; }',
      '.pip-live { display: inline-flex; align-items: center; gap: 6px; font-size: 11px; font-weight: 700; color: #1E3A8A; letter-spacing: 0.02em; }',
      '.pip-live-dot { width: 7px; height: 7px; border-radius: 50%; background: #15803D; }',
      '.pip-actions { display: inline-flex; align-items: center; gap: 4px; }',
      '.pip-icon-btn { appearance: none; border: 1px solid transparent; background: transparent; color: #475569; width: 26px; height: 26px; border-radius: 7px; display: inline-flex; align-items: center; justify-content: center; cursor: pointer; font-size: 13px; font-weight: 700; line-height: 1; }',
      '.pip-icon-btn:hover { background: #E2E8F0; color: #0F172A; }',
      '.pip-stage { position: relative; width: 100%; aspect-ratio: 16 / 9.4; background: #F1F5F9; cursor: pointer; overflow: hidden; }',
      'canvas { width: 100%; height: 100%; display: block; }',
      '.pip-progress { height: 3px; width: 100%; background: #E2E8F0; display: flex; gap: 2px; }',
      '.pip-seg { flex: 1; background: #E2E8F0; overflow: hidden; position: relative; }',
      '.pip-seg-fill { height: 100%; width: 0%; background: #F97316; transition: width 0.1s linear; }',
      '.pip-body { padding: 10px 12px 12px; }',
      '.pip-ch-row { display: flex; align-items: center; justify-content: space-between; margin-bottom: 4px; }',
      '.pip-badge { font-size: 10px; font-weight: 800; color: #9A3412; background: #FFF7ED; border: 1px solid #FED7AA; padding: 2px 7px; border-radius: 999px; letter-spacing: 0.03em; }',
      '.pip-dots { display: inline-flex; gap: 4px; }',
      '.pip-dot { width: 18px; height: 18px; border-radius: 5px; border: 1px solid #CBD5E1; background: #FFFFFF; color: #475569; font-size: 10px; font-weight: 700; cursor: pointer; padding: 0; }',
      '.pip-dot.active { background: #1E3A8A; border-color: #1E3A8A; color: #FFFFFF; }',
      '.pip-title { font-size: 13.5px; font-weight: 800; color: #0F172A; margin: 3px 0 3px; line-height: 1.25; }',
      '.pip-desc { font-size: 11.5px; color: #475569; line-height: 1.42; margin: 0 0 10px; min-height: 32px; }',
      '.pip-cta-row { display: flex; align-items: center; gap: 7px; }',
      '.pip-cta { flex: 1; display: inline-flex; align-items: center; justify-content: center; gap: 5px; background: #1E3A8A; color: #FFFFFF; text-decoration: none; font-size: 12px; font-weight: 700; padding: 8px 10px; border-radius: 9px; transition: background 0.15s ease; }',
      '.pip-cta:hover { background: #1E40AF; }',
      '.pip-expand-btn { appearance: none; border: 1px solid #CBD5E1; background: #F8FAFC; color: #0F172A; font-size: 11.5px; font-weight: 700; padding: 8px 10px; border-radius: 9px; cursor: pointer; }',
      '.pip-expand-btn:hover { background: #EFF6FF; border-color: #93C5FD; color: #1E3A8A; }',
      /* Expanded Cinema Modal */
      '.pip-modal-backdrop { position: fixed; inset: 0; z-index: 2147483600; background: rgba(15,23,42,0.62); backdrop-filter: blur(4px); display: none; align-items: center; justify-content: center; padding: 16px; }',
      '.pip-modal-backdrop.open { display: flex; }',
      '.pip-modal { width: 100%; max-width: 820px; background: #FFFFFF; border-radius: 20px; border: 1px solid #CBD5E1; box-shadow: 0 28px 64px rgba(15,23,42,0.28); overflow: hidden; color: #0F172A; }',
      '.pip-modal-head { display: flex; align-items: center; justify-content: space-between; padding: 14px 20px; background: #F8FAFC; border-bottom: 1px solid #E2E8F0; }',
      '.pip-modal-head h3 { margin: 0; font-size: 16px; font-weight: 800; color: #0F172A; }',
      '.pip-modal-tabs { display: grid; grid-template-columns: repeat(4, 1fr); gap: 8px; padding: 12px 20px; background: #FFFFFF; border-bottom: 1px solid #E2E8F0; }',
      '.pip-tab { appearance: none; border: 1px solid #E2E8F0; background: #F8FAFC; color: #334155; padding: 9px 10px; border-radius: 10px; font-size: 12px; font-weight: 700; cursor: pointer; text-align: left; }',
      '.pip-tab.active { background: #EFF6FF; border-color: #1E3A8A; color: #1E3A8A; }',
      '.pip-modal-stage { width: 100%; aspect-ratio: 16 / 9; background: #F1F5F9; }',
      '.pip-modal-foot { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 12px; padding: 14px 20px; background: #F8FAFC; border-top: 1px solid #E2E8F0; }',
      '.pip-modal-foot p { margin: 0; font-size: 13px; color: #334155; max-width: 500px; }',
      '.pip-modal-cta { display: inline-flex; align-items: center; gap: 8px; background: #F97316; color: #FFFFFF; text-decoration: none; font-size: 13.5px; font-weight: 800; padding: 11px 18px; border-radius: 10px; }',
      '.pip-modal-cta:hover { background: #EA580C; }',
      '@media (max-width: 640px) { .pip-wrap { right: 10px; left: 10px; bottom: 10px; width: auto; } .pip-modal-tabs { grid-template-columns: repeat(2, 1fr); } }'
    ].join('\n');
    shadow.appendChild(style);

    var container = document.createElement('div');
    container.innerHTML = [
      '<button class="pip-pill" id="pipPill" type="button" aria-label="Open 60-second FieldZenPro product tour">',
      '  <span class="pip-pill-dot"></span>',
      '  <span>&#9654; Watch the dispatch board tour</span>',
      '</button>',
      '<div class="pip-wrap" id="pipCard">',
      '  <div class="pip-top">',
      '    <span class="pip-live"><span class="pip-live-dot"></span>PRODUCT WALKTHROUGH</span>',
      '    <div class="pip-actions">',
      '      <button class="pip-icon-btn" id="pipPlayBtn" type="button" title="Pause / Play">&#10074;&#10074;</button>',
      '      <button class="pip-icon-btn" id="pipNativeBtn" type="button" title="Pop-out Picture-in-Picture">&#8599;</button>',
      '      <button class="pip-icon-btn" id="pipMinBtn" type="button" title="Minimize">&ndash;</button>',
      '      <button class="pip-icon-btn" id="pipCloseBtn" type="button" title="Close">&times;</button>',
      '    </div>',
      '  </div>',
      '  <div class="pip-stage" id="pipStage" title="Click to expand walkthrough">',
      '    <canvas id="pipCanvas" width="560" height="330"></canvas>',
      '  </div>',
      '  <div class="pip-progress">',
      '    <div class="pip-seg"><div class="pip-seg-fill" id="seg0"></div></div>',
      '    <div class="pip-seg"><div class="pip-seg-fill" id="seg1"></div></div>',
      '    <div class="pip-seg"><div class="pip-seg-fill" id="seg2"></div></div>',
      '    <div class="pip-seg"><div class="pip-seg-fill" id="seg3"></div></div>',
      '  </div>',
      '  <div class="pip-body">',
      '    <div class="pip-ch-row">',
      '      <span class="pip-badge" id="pipBadge">1 / 4  WEEKLY DISPATCH BOARD</span>',
      '      <div class="pip-dots">',
      '        <button class="pip-dot active" data-ch="0" type="button">1</button>',
      '        <button class="pip-dot" data-ch="1" type="button">2</button>',
      '        <button class="pip-dot" data-ch="2" type="button">3</button>',
      '        <button class="pip-dot" data-ch="3" type="button">4</button>',
      '      </div>',
      '    </div>',
      '    <div class="pip-title" id="pipTitle">Drag, hover &amp; sequence Mon&ndash;Fri</div>',
      '    <p class="pip-desc" id="pipDesc">Hover a stop, drag it onto a day, reorder with one click, then hit Build Week to route the rest.</p>',
      '    <div class="pip-cta-row">',
      '      <a class="pip-cta" href="/try?src=blog_pip">Try Live Product &rarr;</a>',
      '      <button class="pip-expand-btn" id="pipExpandBtn" type="button">Expand</button>',
      '    </div>',
      '  </div>',
      '</div>',
      '<div class="pip-modal-backdrop" id="pipModalBackdrop">',
      '  <div class="pip-modal" role="dialog" aria-label="FieldZenPro Interactive Product Tour">',
      '    <div class="pip-modal-head">',
      '      <h3>FieldZenPro &mdash; Weekly Dispatch Board Walkthrough</h3>',
      '      <button class="pip-icon-btn" id="pipModalClose" type="button" title="Close modal">&times;</button>',
      '    </div>',
      '    <div class="pip-modal-tabs">',
      '      <button class="pip-tab active" data-mch="0" type="button">1. Weekly Dispatch Board</button>',
      '      <button class="pip-tab" data-mch="1" type="button">2. 50+ Truck Simple Mode</button>',
      '      <button class="pip-tab" data-mch="2" type="button">3. Muse AI Commands</button>',
      '      <button class="pip-tab" data-mch="3" type="button">4. Custom Shop Workflow</button>',
      '    </div>',
      '    <div class="pip-modal-stage">',
      '      <canvas id="pipModalCanvas" width="820" height="460"></canvas>',
      '    </div>',
      '    <div class="pip-modal-foot">',
      '      <p id="pipModalCaption">No signup wall: test FieldZenPro immediately with preloaded jobs, then verify via email only if you choose to save.</p>',
      '      <a class="pip-modal-cta" href="/try?src=blog_pip_modal">Open Instant Product Workspace &rarr;</a>',
      '    </div>',
      '  </div>',
      '</div>'
    ].join('\n');
    shadow.appendChild(container);

    var pill = shadow.getElementById('pipPill');
    if (window.location.pathname === '/') { pill.style.right = 'auto'; pill.style.left = '16px'; }
    var card = shadow.getElementById('pipCard');
    var playBtn = shadow.getElementById('pipPlayBtn');
    var nativeBtn = shadow.getElementById('pipNativeBtn');
    var minBtn = shadow.getElementById('pipMinBtn');
    var closeBtn = shadow.getElementById('pipCloseBtn');
    var expandBtn = shadow.getElementById('pipExpandBtn');
    var stage = shadow.getElementById('pipStage');
    var canvas = shadow.getElementById('pipCanvas');
    var ctx = canvas.getContext('2d');
    var modalBackdrop = shadow.getElementById('pipModalBackdrop');
    var modalClose = shadow.getElementById('pipModalClose');
    var modalCanvas = shadow.getElementById('pipModalCanvas');
    var modalCtx = modalCanvas.getContext('2d');
    var badgeEl = shadow.getElementById('pipBadge');
    var titleEl = shadow.getElementById('pipTitle');
    var descEl = shadow.getElementById('pipDesc');
    var modalCaption = shadow.getElementById('pipModalCaption');
    var dots = shadow.querySelectorAll('.pip-dot');
    var modalTabs = shadow.querySelectorAll('.pip-tab');
    var segs = [
      shadow.getElementById('seg0'),
      shadow.getElementById('seg1'),
      shadow.getElementById('seg2'),
      shadow.getElementById('seg3')
    ];

    var state = {
      playing: true,
      minimized: isMobile || window.location.pathname === '/',
      modalOpen: false,
      chapter: 0,
      elapsed: 0,
      lastTs: performance.now(),
      pipVideo: null
    };

    // ---- anonymous engagement telemetry (clicks + watch seconds) ----
    var tb = {};
    function sid() {
      try {
        var v = localStorage.getItem('fzp_anon_sid');
        if (!v) { v = (window.crypto && crypto.randomUUID ? crypto.randomUUID() : String(Date.now()) + Math.random().toString(16).slice(2)).replace(/-/g, ''); localStorage.setItem('fzp_anon_sid', v); }
        return v;
      } catch (_) { return 'anon' + Date.now(); }
    }
    function track(key, label, clicks, secs) {
      var b = tb[key] || (tb[key] = { c: 0, s: 0, l: label });
      b.c += clicks || 0; b.s += secs || 0;
    }
    function flush(beacon) {
      var keys = Object.keys(tb);
      if (!keys.length) return;
      var events = keys.map(function (k) { return { source: 'pip_video', featureKey: k, featureLabel: tb[k].l, clicks: tb[k].c, seconds: tb[k].s }; });
      tb = {};
      var company = '';
      try { var m = localStorage.getItem('fzp_magic_profile'); if (m) company = JSON.parse(m).company || ''; } catch (_) {}
      var payload = JSON.stringify({ sessionId: sid(), pagePath: location.pathname, companyHint: company, events: events });
      try {
        if (beacon && navigator.sendBeacon) navigator.sendBeacon('/api/analytics/track', new Blob([payload], { type: 'application/json' }));
        else fetch('/api/analytics/track', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: payload, keepalive: true }).catch(function () {});
      } catch (_) {}
    }
    var CH_KEYS = [['pip_chapter_0_dispatch', 'Chapter: Weekly Dispatch Board'], ['pip_chapter_1_truck', 'Chapter: Truck Simple Mode'], ['pip_chapter_2_muse', 'Chapter: Muse AI'], ['pip_chapter_3_workflow', 'Chapter: Custom Workflow']];
    setInterval(function () { flush(false); }, 10000);
    document.addEventListener('visibilitychange', function () { if (document.visibilityState === 'hidden') flush(true); });
    window.addEventListener('pagehide', function () { flush(true); });
    shadow.addEventListener('click', function (e) {
      var t = e.target;
      if (!t || !t.closest) return;
      if (t.closest('.pip-cta') || t.closest('.pip-modal-cta')) { track('pip_cta_try', 'Clicked Try Live Product', 1, 0); flush(true); }
    }, true);

    function syncVisibility() {
      if (state.minimized) {
        card.classList.add('hidden');
        pill.classList.add('active');
      } else {
        card.classList.remove('hidden');
        pill.classList.remove('active');
      }
    }
    syncVisibility();

    function selectChapter(idx) {
      state.chapter = idx % CHAPTERS.length;
      state.elapsed = 0;
      var ch = CHAPTERS[state.chapter];
      badgeEl.textContent = ch.badge;
      titleEl.textContent = ch.title;
      descEl.textContent = ch.caption;
      modalCaption.textContent = ch.caption;
      dots.forEach(function (d, i) { d.classList.toggle('active', i === state.chapter); });
      modalTabs.forEach(function (t, i) { t.classList.toggle('active', i === state.chapter); });
    }

    dots.forEach(function (d) {
      d.addEventListener('click', function () {
        var ci = parseInt(d.getAttribute('data-ch'), 10) || 0;
        track(CH_KEYS[ci][0], CH_KEYS[ci][1], 1, 0);
        selectChapter(ci);
      });
    });
    modalTabs.forEach(function (t) {
      t.addEventListener('click', function () {
        var ci2 = parseInt(t.getAttribute('data-mch'), 10) || 0;
        track(CH_KEYS[ci2][0], CH_KEYS[ci2][1], 1, 0);
        selectChapter(ci2);
      });
    });

    pill.addEventListener('click', function () {
      track('pip_open_pill', 'Opened the video from the pill', 1, 0);
      state.minimized = false;
      syncVisibility();
    });
    minBtn.addEventListener('click', function () {
      state.minimized = true;
      syncVisibility();
    });
    closeBtn.addEventListener('click', function () {
      track('pip_close', 'Closed the video', 1, 0); flush(true);
      sessionStorage.setItem('fzp_pip_dismissed', '1');
      state.playing = false;
      host.remove();
    });
    playBtn.addEventListener('click', function () {
      track('pip_play_pause', 'Play / pause', 1, 0);
      state.playing = !state.playing;
      playBtn.innerHTML = state.playing ? '&#10074;&#10074;' : '&#9654;';
    });

    function openModal() {
      track('pip_expand_modal', 'Expanded the walkthrough', 1, 0);
      state.modalOpen = true;
      modalBackdrop.classList.add('open');
    }
    function closeModal() {
      state.modalOpen = false;
      modalBackdrop.classList.remove('open');
    }
    expandBtn.addEventListener('click', openModal);
    stage.addEventListener('click', openModal);
    modalClose.addEventListener('click', closeModal);
    modalBackdrop.addEventListener('click', function (e) {
      if (e.target === modalBackdrop) closeModal();
    });

    nativeBtn.addEventListener('click', function () {
      track('pip_native_pip', 'Popped out Picture-in-Picture', 1, 0);
      try {
        if (document.pictureInPictureEnabled && canvas.captureStream) {
          if (!state.pipVideo) {
            var v = document.createElement('video');
            v.muted = true;
            v.playsInline = true;
            v.srcObject = canvas.captureStream(24);
            state.pipVideo = v;
          }
          state.pipVideo.play().then(function () {
            return state.pipVideo.requestPictureInPicture();
          }).catch(function () {
            openModal();
          });
        } else {
          openModal();
        }
      } catch (_) {
        openModal();
      }
    });

    function roundRect(c, x, y, w, h, r, fill, stroke) {
      c.beginPath();
      c.moveTo(x + r, y);
      c.arcTo(x + w, y, x + w, y + h, r);
      c.arcTo(x + w, y + h, x, y + h, r);
      c.arcTo(x, y + h, x, y, r);
      c.arcTo(x, y, x + w, y, r);
      c.closePath();
      if (fill) { c.fillStyle = fill; c.fill(); }
      if (stroke) { c.strokeStyle = stroke; c.lineWidth = 1; c.stroke(); }
    }

    function drawFrame(c, w, h, chIdx, prog) {
      var s = w / 560;
      c.save();
      c.scale(s, s);
      var W = 560, H = Math.round(h / s);

      // App shell background
      c.fillStyle = '#F8FAFC';
      c.fillRect(0, 0, W, H);

      // Left permanent sidebar
      c.fillStyle = '#FFFFFF';
      c.fillRect(0, 0, 118, H);
      c.strokeStyle = '#E2E8F0';
      c.beginPath(); c.moveTo(118, 0); c.lineTo(118, H); c.stroke();

      // Brand header in sidebar
      roundRect(c, 10, 10, 18, 18, 5, '#1E3A8A');
      c.fillStyle = '#0F172A';
      c.font = '800 11px Inter, sans-serif';
      c.fillText('FieldZenPro', 34, 23);

      var navItems = ['1-Screen HQ', 'Dispatch', 'Truck Mode', 'Customers', 'Invoices'];
      var activeNav = chIdx === 0 ? 1 : (chIdx === 1 ? 2 : 0);
      for (var i = 0; i < navItems.length; i++) {
        var ny = 40 + i * 27;
        if (i === activeNav) {
          roundRect(c, 8, ny, 102, 22, 6, '#EFF6FF', '#BFDBFE');
          c.fillStyle = '#1E3A8A';
          c.font = '700 10px Inter, sans-serif';
        } else {
          c.fillStyle = '#475569';
          c.font = '500 10px Inter, sans-serif';
        }
        c.fillText(navItems[i], 16, ny + 14);
      }

      // Top bar
      c.fillStyle = '#FFFFFF';
      c.fillRect(119, 0, W - 119, 34);
      c.strokeStyle = '#E2E8F0';
      c.beginPath(); c.moveTo(119, 34); c.lineTo(W, 34); c.stroke();

      if (chIdx !== 0) {
        roundRect(c, 430, 7, 118, 20, 10, chIdx === 1 ? '#DCFCE7' : '#EFF6FF', chIdx === 1 ? '#86EFAC' : '#BFDBFE');
        c.fillStyle = chIdx === 1 ? '#15803D' : '#1E3A8A';
        c.font = '700 9.5px Inter, sans-serif';
        c.fillText(chIdx === 1 ? 'Simple Truck Mode: ON' : 'Zero-Friction Workspace', 438, 20);
      }

      if (chIdx === 0) {
        // CHAPTER 1: Weekly Dispatch Board (hover, drag & drop, reorder, Build Week)
        var lerp = function (p, q, t) { return p + (q - p) * Math.max(0, Math.min(1, t)); };
        var ease = function (t) { t = Math.max(0, Math.min(1, t)); return t * t * (3 - 2 * t); };
        var seg = function (t, a0, b0) { return ease((t - a0) / (b0 - a0)); };

        c.fillStyle = '#0F172A';
        c.font = '800 13px Inter, sans-serif';
        c.fillText('Weekly Dispatch Board', 132, 22);

        // toolbar buttons
        var built = prog > 0.9;
        roundRect(c, 392, 8, 74, 20, 6, built ? '#15803D' : '#F97316');
        c.fillStyle = '#FFFFFF'; c.font = '700 9.5px Inter, sans-serif';
        c.fillText(built ? 'Week built' : 'Build Week', 404, 21);
        roundRect(c, 472, 8, 70, 20, 6, '#FFFFFF', '#CBD5E1');
        c.fillStyle = '#334155'; c.fillText('Export CSV', 483, 21);

        var colTop = 44, colH = 262, qx = 130, qw = 80, dx0 = 214, dw = 66, gap = 4;
        var dayNames = ['MON', 'TUE', 'WED', 'THU', 'FRI'];
        var dropCol = (prog > 0.28 && prog < 0.58) ? 1 : -1;

        // queue column
        roundRect(c, qx, colTop, qw, colH, 8, '#FFFBF5', '#FED7AA');
        c.fillStyle = '#9A3412'; c.font = '800 8.5px Inter, sans-serif';
        c.fillText('UNSCHEDULED', qx + 8, colTop + 14);
        // day columns
        for (var di = 0; di < 5; di++) {
          var cx = dx0 + di * (dw + gap);
          var hot = di === dropCol;
          roundRect(c, cx, colTop, dw, colH, 8, hot ? '#EFF6FF' : '#F8FAFC', hot ? '#1E3A8A' : '#E2E8F0');
          if (hot) { c.strokeStyle = 'rgba(30,58,138,0.25)'; c.lineWidth = 3; c.strokeRect(cx - 1, colTop - 1, dw + 2, colH + 2); c.lineWidth = 1; }
          c.fillStyle = '#334155'; c.font = '800 9px Inter, sans-serif';
          c.fillText(dayNames[di] + ' ' + (15 + di), cx + 6, colTop + 14);
        }

        var drawStop = function (x, y, w, tag, name, state2, glow) {
          if (glow) { c.shadowColor = 'rgba(15,23,42,0.28)'; c.shadowBlur = 10; c.shadowOffsetY = 4; }
          roundRect(c, x, y, w, 40, 7, state2 === 'pri' ? '#FFFFFF' : '#FFFFFF', glow ? '#1E3A8A' : '#CBD5E1');
          c.shadowColor = 'transparent'; c.shadowBlur = 0; c.shadowOffsetY = 0;
          if (state2 === 'pri') { c.fillStyle = '#F97316'; c.fillRect(x, y + 6, 3, 28); }
          c.fillStyle = '#1E3A8A'; c.font = '700 8px monospace'; c.fillText(tag, x + 7, y + 13);
          c.fillStyle = '#0F172A'; c.font = '800 9px Inter, sans-serif'; c.fillText(name, x + 7, y + 26);
          c.fillStyle = '#64748B'; c.font = '600 7.5px Inter, sans-serif'; c.fillText(state2 === 'pri' ? 'Needs tech' : 'Mike R.', x + 7, y + 36);
        };

        var colX = function (i) { return dx0 + i * (dw + gap) + 4; };
        // static stops
        drawStop(colX(0), colTop + 22, dw - 8, '#1 WO-1042', 'Harbor View', 'ok');
        drawStop(colX(3), colTop + 22, dw - 8, '#1 WO-1047', 'Maple Ridge', 'ok');

        var dropped = prog >= 0.58;
        var swapped = prog >= 0.74;
        // TUE column stack
        var pine = { y: colTop + 22 }, oak = { y: colTop + 66 };
        if (swapped) { pine.y = colTop + 66; oak.y = colTop + 22; }
        drawStop(colX(1), pine.y, dw - 8, (swapped ? '#2' : '#1') + ' WO-1043', 'Pine Street', 'ok');
        if (dropped) drawStop(colX(1), oak.y, dw - 8, (swapped ? '#1' : '#2') + ' WO-1041', 'Oakridge', 'ok');

        // queue cards
        var qy = [colTop + 22, colTop + 66, colTop + 110];
        var queueNames = [['WO-1041', 'Oakridge'], ['WO-1045', 'Harbor Grill'], ['WO-1046', 'Casco Bay']];
        if (built) {
          drawStop(colX(2), colTop + 22, dw - 8, '#1 WO-1045', 'Harbor Grill', 'ok');
          drawStop(colX(4), colTop + 22, dw - 8, '#1 WO-1046', 'Casco Bay', 'ok');
        } else {
          drawStop(qx + 4, qy[1] - (dropped ? 44 : 0), qw - 8, queueNames[1][0], queueNames[1][1], 'pri');
          drawStop(qx + 4, qy[2] - (dropped ? 44 : 0), qw - 8, queueNames[2][0], queueNames[2][1], 'pri');
        }

        // cursor path + dragged card
        var cx0 = 150, cy0 = 190;                       // start
        var qCardX = qx + 44, qCardY = qy[0] + 18;       // on Oakridge in queue
        var tueX = colX(1) + 30, tueY = colTop + 108;
        var upX = colX(1) + dw - 14, upY = oak.y + 6;    // up arrow (after drop, card is #2 at pine.y...)
        var btnX = 456, btnY = 25;
        var cur = { x: cx0, y: cy0 };
        var dragging = prog > 0.28 && prog < 0.58;
        if (!dropped) {
          // card still in queue (or being dragged)
          if (!dragging) {
            drawStop(qx + 4, qy[0], qw - 8, queueNames[0][0], queueNames[0][1], 'pri', prog > 0.12);
          }
        }
        if (prog <= 0.28) {
          var t1 = seg(prog, 0, 0.24);
          cur.x = lerp(cx0, qCardX, t1); cur.y = lerp(cy0, qCardY, t1);
          if (prog > 0.12) {
            // hover tooltip
            roundRect(c, qx + 84, qy[0] - 6, 108, 46, 8, '#0F172A');
            c.fillStyle = '#FFFFFF'; c.font = '700 8.5px Inter, sans-serif'; c.fillText('Oakridge Medical Plaza', qx + 92, qy[0] + 8);
            c.fillStyle = '#CBD5E1'; c.font = '600 8px Inter, sans-serif';
            c.fillText('1402 Congress St', qx + 92, qy[0] + 20);
            c.fillText('(207) 555-0148', qx + 92, qy[0] + 31);
          }
        } else if (dragging) {
          var t2 = seg(prog, 0.28, 0.56);
          cur.x = lerp(qCardX, tueX, t2); cur.y = lerp(qCardY, tueY, t2);
          drawStop(cur.x - 28, cur.y - 18, qw - 8, queueNames[0][0], queueNames[0][1], 'pri', true);
        } else if (prog < 0.74) {
          cur.x = tueX; cur.y = tueY;
          var t3 = seg(prog, 0.62, 0.72);
          cur.x = lerp(tueX, upX, t3); cur.y = lerp(tueY, oak.y + 8, t3);
        } else if (prog < 0.86) {
          var t4 = seg(prog, 0.78, 0.86);
          cur.x = lerp(upX, btnX, t4); cur.y = lerp(oak.y + 8, btnY, t4);
        } else {
          cur.x = btnX; cur.y = btnY;
        }
        // hover reorder arrows on the dropped card
        if (dropped && prog < 0.76) {
          roundRect(c, colX(1) + dw - 24, oak.y + 2, 14, 14, 4, prog > 0.7 ? '#1E3A8A' : '#FFFFFF', '#CBD5E1');
          c.fillStyle = prog > 0.7 ? '#FFFFFF' : '#334155'; c.font = '800 9px Inter, sans-serif'; c.fillText('\u2191', colX(1) + dw - 21, oak.y + 12);
        }
        if (built) {
          roundRect(c, 214, colTop + colH - 28, 330, 22, 7, '#DCFCE7', '#86EFAC');
          c.fillStyle = '#15803D'; c.font = '800 9.5px Inter, sans-serif';
          c.fillText('\u2713 Week routed \u2014 3 stops added, crew notified', 224, colTop + colH - 13);
        }
        // cursor
        c.fillStyle = '#F97316';
        c.beginPath(); c.arc(cur.x, cur.y, 6, 0, Math.PI * 2); c.fill();
        c.strokeStyle = '#FFFFFF'; c.lineWidth = 1.5; c.beginPath(); c.arc(cur.x, cur.y, 6, 0, Math.PI * 2); c.stroke(); c.lineWidth = 1;
      } else if (chIdx === 1) {
        // CHAPTER 2: 50+ Friendly Truck Simple Mode
        c.fillStyle = '#0F172A';
        c.font = '800 13px Inter, sans-serif';
        c.fillText('Truck Simple Mode — Giant Tap Targets in the Cab', 132, 22);

        roundRect(c, 132, 46, 414, 260, 12, '#FFFFFF', '#CBD5E1');
        c.fillStyle = '#1E3A8A';
        c.font = '800 11px monospace';
        c.fillText('STOP #1 TODAY  |  WO-1042', 148, 70);
        c.fillStyle = '#0F172A';
        c.font = '800 16px Inter, sans-serif';
        c.fillText('Acumen Equipment — Hydraulic Lift Tune-Up', 148, 94);
        c.fillStyle = '#334155';
        c.font = '600 11.5px Inter, sans-serif';
        c.fillText('1958 Washington Ave, Portland, ME  |  (207) 245-0780', 148, 114);

        var step1Done = prog > 0.25;
        var step2Done = prog > 0.55;
        var step3Done = prog > 0.80;

        roundRect(c, 148, 132, 185, 46, 10, step1Done ? '#DCFCE7' : '#1E3A8A', step1Done ? '#15803D' : null);
        c.fillStyle = step1Done ? '#15803D' : '#FFFFFF';
        c.font = '800 12px Inter, sans-serif';
        c.fillText(step1Done ? 'Checked In (8:58 AM)' : '1. Tap to Check In', 166, 159);

        roundRect(c, 345, 132, 185, 46, 10, step2Done ? '#DCFCE7' : '#F8FAFC', '#CBD5E1');
        c.fillStyle = step2Done ? '#15803D' : '#0F172A';
        c.font = '800 12px Inter, sans-serif';
        c.fillText(step2Done ? '3/3 Safety Checks Done' : '2. Tap Checklist', 362, 159);

        roundRect(c, 148, 192, 382, 52, 10, step3Done ? '#15803D' : '#F97316');
        c.fillStyle = '#FFFFFF';
        c.font = '800 13.5px Inter, sans-serif';
        c.fillText(step3Done ? 'Completed & Customer Receipt Texted!' : '3. Complete Job & Send Receipt ($245.00)', 196, 223);
      } else if (chIdx === 2) {
        // CHAPTER 3: Muse AI Command Copilot
        c.fillStyle = '#0F172A';
        c.font = '800 13px Inter, sans-serif';
        c.fillText('Muse AI Copilot — Natural Language Dispatch', 132, 22);

        roundRect(c, 132, 46, 414, 260, 12, '#FFFFFF', '#CBD5E1');
        roundRect(c, 148, 62, 382, 36, 9, '#F8FAFC', '#1E3A8A');
        var cmd = 'Assign all morning HVAC & parts-ready jobs to Mike';
        var typed = cmd.slice(0, Math.min(cmd.length, Math.floor(prog * cmd.length * 1.8)));
        c.fillStyle = '#0F172A';
        c.font = '600 11.5px Inter, sans-serif';
        c.fillText('> ' + typed, 160, 84);

        if (prog > 0.42) {
          roundRect(c, 148, 112, 382, 122, 10, '#EFF6FF', '#93C5FD');
          c.fillStyle = '#1E3A8A';
          c.font = '800 11px Inter, sans-serif';
          c.fillText('MUSE AI ACTION PLAN READY (3 WORK ORDERS):', 162, 133);
          c.fillStyle = '#0F172A';
          c.font = '600 11px Inter, sans-serif';
          c.fillText('- WO-1042 Oakridge Dental -> Mike R. (9:00 AM)', 162, 155);
          c.fillText('- WO-1039 Summit Cold Storage (Parts In) -> Mike R. (11:30 AM)', 162, 174);
          c.fillText('- WO-1045 Bayside Clinic -> Mike R. (2:00 PM)', 162, 193);

          roundRect(c, 162, 203, 168, 24, 6, prog > 0.74 ? '#15803D' : '#1E3A8A');
          c.fillStyle = '#FFFFFF';
          c.font = '700 10px Inter, sans-serif';
          c.fillText(prog > 0.74 ? 'Dispatched in 1 Click!' : 'Confirm & Dispatch All', 176, 219);
        }
      } else {
        // CHAPTER 4: Multi-Company Custom Workflow Studio
        c.fillStyle = '#0F172A';
        c.font = '800 13px Inter, sans-serif';
        c.fillText('Custom Workflow Built Around Your Exact Business', 132, 22);

        var isEngine = prog > 0.48;
        roundRect(c, 132, 46, 414, 260, 12, '#FFFFFF', '#CBD5E1');
        roundRect(c, 148, 62, 184, 30, 8, !isEngine ? '#1E3A8A' : '#F1F5F9');
        c.fillStyle = !isEngine ? '#FFFFFF' : '#334155';
        c.font = '700 10.5px Inter, sans-serif';
        c.fillText('Company A: Commercial HVAC', 160, 81);

        roundRect(c, 344, 62, 186, 30, 8, isEngine ? '#F97316' : '#F1F5F9');
        c.fillStyle = isEngine ? '#FFFFFF' : '#334155';
        c.fillText('Company B: Mobile Equipment', 356, 81);

        roundRect(c, 148, 106, 382, 180, 10, '#F8FAFC', '#CBD5E1');
        c.fillStyle = '#1E3A8A';
        c.font = '800 11.5px Inter, sans-serif';
        c.fillText(isEngine ? 'ISOLATED WORKFLOW: MOBILE SMALL ENGINE SHOP' : 'ISOLATED WORKFLOW: COMMERCIAL HVAC CONTRACTOR', 162, 128);

        c.fillStyle = '#0F172A';
        c.font = '600 11px Inter, sans-serif';
        if (isEngine) {
          c.fillText('Menu Label: "Mobile Repair Stops"  |  UI: Simple Truck Mode', 162, 154);
          c.fillText('Custom Field 1: Engine Make / Horsepower / Serial #', 162, 176);
          c.fillText('Custom Field 2: Blade & Carburetor Inspection Result', 162, 198);
          c.fillStyle = '#15803D';
          c.fillText('100% isolated from Company A on one cloud platform.', 162, 228);
        } else {
          c.fillText('Menu Label: "Service Dispatches"  |  UI: Full Dispatch + Quotes', 162, 154);
          c.fillText('Custom Field 1: EPA Refrigerant Type & Charge (lbs)', 162, 176);
          c.fillText('Custom Field 2: Rooftop RTU Tonnage & Filter Size', 162, 198);
          c.fillStyle = '#15803D';
          c.fillText('Customized modules, fields & checklists included.', 162, 228);
        }
      }

      c.restore();
    }

    var watchAcc = 0;
    function tick(now) {
      if (!document.body.contains(host)) return;
      var dt = Math.min(100, now - state.lastTs);
      state.lastTs = now;

      var ch = CHAPTERS[state.chapter];
      if (state.playing && (!state.minimized || state.modalOpen)) {
        state.elapsed += dt;
        if (document.visibilityState === 'visible') {
          watchAcc += dt;
          if (watchAcc >= 1000) { var wsec = Math.floor(watchAcc / 1000); watchAcc -= wsec * 1000; track(CH_KEYS[state.chapter][0], CH_KEYS[state.chapter][1] + ' (watch time)', 0, wsec); }
        }
        if (state.elapsed >= ch.duration) {
          selectChapter((state.chapter + 1) % CHAPTERS.length);
          ch = CHAPTERS[state.chapter];
        }
      }

      var prog = Math.min(1, state.elapsed / ch.duration);
      for (var i = 0; i < segs.length; i++) {
        segs[i].style.width = i < state.chapter ? '100%' : (i === state.chapter ? (prog * 100).toFixed(1) + '%' : '0%');
      }

      if (!state.minimized || state.pipVideo) {
        drawFrame(ctx, canvas.width, canvas.height, state.chapter, prog);
      }
      if (state.modalOpen) {
        drawFrame(modalCtx, modalCanvas.width, modalCanvas.height, state.chapter, prog);
      }
      requestAnimationFrame(tick);
    }
    requestAnimationFrame(tick);
  }

  function scheduleMount() {
    var mounted = false;
    function trigger() {
      if (mounted) return;
      mounted = true;
      if ('requestIdleCallback' in window) {
        window.requestIdleCallback(mountPipPlayer, { timeout: 2000 });
      } else {
        setTimeout(mountPipPlayer, 400);
      }
    }
    if (document.readyState === 'complete') {
      setTimeout(trigger, 1100);
    } else {
      window.addEventListener('load', function () { setTimeout(trigger, 1100); }, { once: true });
    }
    window.addEventListener('scroll', trigger, { once: true, passive: true });
  }

  scheduleMount();
})();
