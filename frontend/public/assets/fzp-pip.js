/**
 * FieldZenPro Floating Picture-in-Picture (PiP) Interactive Product Video Walkthrough
 * Complete 5-Step End-to-End Field Service Workflow:
 * 1. Create Customer & Job -> 2. Dispatch to Technician -> 3. Technician & Offline Mode -> 4. Invoice & PDF -> 5. QuickBooks Sync
 * Zero-CLS, Zero-LCP impact (lazy-mounted via requestIdleCallback in isolated Shadow DOM).
 */
(function () {
  'use strict';
  if (typeof window === 'undefined' || window.__fzpPipLoaded) return;
  window.__fzpPipLoaded = true;

  // Capture first-touch & last-marketing-page attribution for /try trial drop-off tracker
  try {
    var qs = window.location.search || '';
    var p = new URLSearchParams(qs);
    var ref = document.referrer || '';
    var sameHost = ref && ref.indexOf(window.location.hostname) !== -1;
    var hasAdParams = !!(p.get('utm_source') || p.get('utm_medium') || p.get('utm_campaign') || p.get('gclid') || p.get('fbclid') || p.get('msclkid'));
    if (!localStorage.getItem('fzp_first_touch') || hasAdParams) {
      localStorage.setItem('fzp_first_touch', JSON.stringify({
        entryPath: window.location.pathname || '/',
        referrer: sameHost ? '' : ref,
        utmSource: p.get('utm_source') || '',
        utmMedium: p.get('utm_medium') || '',
        utmCampaign: p.get('utm_campaign') || '',
        gclid: p.get('gclid') || '',
        fbclid: p.get('fbclid') || '',
        msclkid: p.get('msclkid') || '',
        ts: Date.now()
      }));
    }
    sessionStorage.setItem('fzp_last_mkt_page', window.location.pathname || '/');
  } catch (_e) { /* ignore storage restrictions */ }

  if (sessionStorage.getItem('fzp_pip_dismissed') === '1') return;

  var CHAPTERS = [
    {
      id: 0,
      badge: '1 / 5  CREATE CUSTOMER & JOB',
      title: 'Search customer & create job on 1 screen',
      caption: 'Select or quick-add a customer (or 1-click import CSV) and log equipment details with zero menu-hopping.',
      duration: 5800
    },
    {
      id: 1,
      badge: '2 / 5  DISPATCH TO TECHNICIAN',
      title: 'Drag onto Mon\u2013Fri board & assign tech',
      caption: 'Drag stops onto a day, assign Mike R. in one click, or tap Build Week to route your entire crew.',
      duration: 6200
    },
    {
      id: 2,
      badge: '3 / 5  TRUCK SIMPLE & OFFLINE MODE',
      title: 'Truck Simple Mode (works offline)',
      caption: 'High-contrast cab buttons for Check-In & Safety Checklists \u2014 saves right on the phone even in 0-bar basements.',
      duration: 6000
    },
    {
      id: 3,
      badge: '4 / 5  1-TAP INVOICE & PAY LINK',
      title: 'Instant FieldZenPro PDF & card pay link',
      caption: 'Generate a clean branded PDF invoice from the truck and text the customer payment link in one tap.',
      duration: 5800
    },
    {
      id: 4,
      badge: '5 / 5  2-WAY QUICKBOOKS SYNC',
      title: 'Live 2-Way QuickBooks Online Sync & CSV/IIF',
      caption: 'Auto-sync customers, invoices & payments two-way with QuickBooks Online (Pro $149.99/mo) or export 1-click CSV/IIF.',
      duration: 5800
    }
  ];

  function mountPipPlayer() {
    if (document.getElementById('fzp-pip-host')) return;

    var isMobile = window.innerWidth < 768;
    var host = document.createElement('div');
    host.id = 'fzp-pip-host';
    host.setAttribute('data-nosnippet', '');
    host.setAttribute('aria-label', 'FieldZenPro End-to-End Product Workflow Tour');
    host.style.userSelect = 'none';
    host.style.webkitUserSelect = 'none';
    document.body.appendChild(host);

    var shadow = host.attachShadow({ mode: 'open' });

    var style = document.createElement('style');
    style.textContent = [
      ':host { all: initial; font-family: Inter, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; user-select: none; -webkit-user-select: none; }',
      '.pip-wrap { position: fixed; right: 18px; bottom: 18px; z-index: 2147483000; width: 324px; background: #FFFFFF; border: 1px solid #CBD5E1; border-radius: 16px; box-shadow: 0 18px 42px rgba(15,23,42,0.18), 0 4px 12px rgba(15,23,42,0.08); overflow: hidden; color: #0F172A; transition: transform 0.22s ease, opacity 0.22s ease; }',
      '.pip-wrap.hidden { display: none; }',
      '.pip-pill { position: fixed; right: 16px; bottom: 16px; z-index: 2147483000; display: none; align-items: center; gap: 10px; background: #1E3A8A; color: #FFFFFF; border: 1px solid #1E40AF; border-radius: 999px; padding: 10px 16px; font-size: 13px; font-weight: 700; cursor: pointer; box-shadow: 0 12px 28px rgba(30,58,138,0.28); }',
      '.pip-pill.active { display: inline-flex; }',
      '.pip-pill-dot { width: 9px; height: 9px; border-radius: 50%; background: #F97316; box-shadow: 0 0 0 3px rgba(249,115,22,0.28); }',
      '.pip-top { display: flex; align-items: center; justify-content: space-between; padding: 8px 11px; background: #F8FAFC; border-bottom: 1px solid #E2E8F0; }',
      '.pip-live { display: inline-flex; align-items: center; gap: 6px; font-size: 10.5px; font-weight: 800; color: #1E3A8A; letter-spacing: 0.02em; }',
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
      '.pip-ch-row { display: flex; align-items: center; justify-content: space-between; margin-bottom: 4px; gap: 4px; }',
      '.pip-badge { font-size: 9.5px; font-weight: 800; color: #9A3412; background: #FFF7ED; border: 1px solid #FED7AA; padding: 2px 7px; border-radius: 999px; letter-spacing: 0.02em; white-space: nowrap; }',
      '.pip-dots { display: inline-flex; gap: 3px; }',
      '.pip-dot { width: 18px; height: 18px; border-radius: 5px; border: 1px solid #CBD5E1; background: #FFFFFF; color: #475569; font-size: 10px; font-weight: 700; cursor: pointer; padding: 0; }',
      '.pip-dot.active { background: #1E3A8A; border-color: #1E3A8A; color: #FFFFFF; }',
      '.pip-title { font-size: 13.5px; font-weight: 800; color: #0F172A; margin: 3px 0 3px; line-height: 1.25; }',
      '.pip-desc { font-size: 11.5px; color: #475569; line-height: 1.42; margin: 0 0 10px; min-height: 32px; }',
      '.pip-cta-row { display: flex; align-items: center; gap: 7px; }',
      '.pip-cta { flex: 1; display: inline-flex; align-items: center; justify-content: center; gap: 5px; background: #1E3A8A; color: #FFFFFF; text-decoration: none; font-size: 12px; font-weight: 700; padding: 8px 10px; border-radius: 9px; transition: background 0.15s ease; }',
      '.pip-cta:hover { background: #1E40AF; }',
      '.pip-expand-btn { appearance: none; border: 1px solid #CBD5E1; background: #F8FAFC; color: #0F172A; font-size: 11.5px; font-weight: 700; padding: 8px 10px; border-radius: 9px; cursor: pointer; }',
      '.pip-expand-btn:hover { background: #EFF6FF; border-color: #93C5FD; color: #1E3A8A; }',
      '.pip-modal-backdrop { position: fixed; inset: 0; z-index: 2147483600; background: rgba(15,23,42,0.62); backdrop-filter: blur(4px); display: none; align-items: center; justify-content: center; padding: 16px; }',
      '.pip-modal-backdrop.open { display: flex; }',
      '.pip-modal { width: 100%; max-width: 860px; background: #FFFFFF; border-radius: 20px; border: 1px solid #CBD5E1; box-shadow: 0 28px 64px rgba(15,23,42,0.28); overflow: hidden; color: #0F172A; }',
      '.pip-modal-head { display: flex; align-items: center; justify-content: space-between; padding: 14px 20px; background: #F8FAFC; border-bottom: 1px solid #E2E8F0; }',
      '.pip-modal-head h3 { margin: 0; font-size: 16px; font-weight: 800; color: #0F172A; }',
      '.pip-modal-tabs { display: grid; grid-template-columns: repeat(5, 1fr); gap: 7px; padding: 12px 20px; background: #FFFFFF; border-bottom: 1px solid #E2E8F0; }',
      '.pip-tab { appearance: none; border: 1px solid #E2E8F0; background: #F8FAFC; color: #334155; padding: 8px 9px; border-radius: 10px; font-size: 11.5px; font-weight: 700; cursor: pointer; text-align: left; }',
      '.pip-tab.active { background: #EFF6FF; border-color: #1E3A8A; color: #1E3A8A; }',
      '.pip-modal-stage { width: 100%; aspect-ratio: 16 / 9; background: #F1F5F9; }',
      '.pip-modal-foot { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 12px; padding: 14px 20px; background: #F8FAFC; border-top: 1px solid #E2E8F0; }',
      '.pip-modal-foot p { margin: 0; font-size: 13px; color: #334155; max-width: 520px; }',
      '.pip-modal-cta { display: inline-flex; align-items: center; gap: 8px; background: #F97316; color: #FFFFFF; text-decoration: none; font-size: 13.5px; font-weight: 800; padding: 11px 18px; border-radius: 10px; }',
      '.pip-modal-cta:hover { background: #EA580C; }',
      '@media (max-width: 680px) { .pip-wrap { right: 10px; left: 10px; bottom: 10px; width: auto; } .pip-modal-tabs { grid-template-columns: repeat(2, 1fr); } }'
    ].join('\n');
    shadow.appendChild(style);

    var container = document.createElement('div');
    container.innerHTML = [
      '<button class="pip-pill" id="pipPill" type="button" aria-label="Open 5-step FieldZenPro workflow tour">',
      '  <span class="pip-pill-dot"></span>',
      '  <span>&#9654; Watch Full Workflow (Customer &rarr; QuickBooks)</span>',
      '</button>',
      '<div class="pip-wrap" id="pipCard">',
      '  <div class="pip-top">',
      '    <span class="pip-live"><span class="pip-live-dot"></span>FULL WORKFLOW TOUR</span>',
      '    <div class="pip-actions">',
      '      <button class="pip-icon-btn" id="pipPlayBtn" type="button" title="Pause / Play">&#10074;&#10074;</button>',
      '      <button class="pip-icon-btn" id="pipNativeBtn" type="button" title="Pop-out Picture-in-Picture">&#8599;</button>',
      '      <button class="pip-icon-btn" id="pipMinBtn" type="button" title="Minimize">&ndash;</button>',
      '      <button class="pip-icon-btn" id="pipCloseBtn" type="button" title="Close">&times;</button>',
      '    </div>',
      '  </div>',
      '  <div class="pip-stage" id="pipStage" title="Click to expand 5-step workflow walkthrough">',
      '    <canvas id="pipCanvas" width="560" height="330"></canvas>',
      '  </div>',
      '  <div class="pip-progress">',
      '    <div class="pip-seg"><div class="pip-seg-fill" id="seg0"></div></div>',
      '    <div class="pip-seg"><div class="pip-seg-fill" id="seg1"></div></div>',
      '    <div class="pip-seg"><div class="pip-seg-fill" id="seg2"></div></div>',
      '    <div class="pip-seg"><div class="pip-seg-fill" id="seg3"></div></div>',
      '    <div class="pip-seg"><div class="pip-seg-fill" id="seg4"></div></div>',
      '  </div>',
      '  <div class="pip-body">',
      '    <div class="pip-ch-row">',
      '      <span class="pip-badge" id="pipBadge">1 / 5  CREATE CUSTOMER &amp; JOB</span>',
      '      <div class="pip-dots">',
      '        <button class="pip-dot active" data-ch="0" type="button">1</button>',
      '        <button class="pip-dot" data-ch="1" type="button">2</button>',
      '        <button class="pip-dot" data-ch="2" type="button">3</button>',
      '        <button class="pip-dot" data-ch="3" type="button">4</button>',
      '        <button class="pip-dot" data-ch="4" type="button">5</button>',
      '      </div>',
      '    </div>',
      '    <div class="pip-title" id="pipTitle">Search customer &amp; create job on 1 screen</div>',
      '    <p class="pip-desc" id="pipDesc">Select or quick-add a customer (or 1-click import CSV) and log equipment details with zero menu-hopping.</p>',
      '    <div class="pip-cta-row">',
      '      <a class="pip-cta" href="/try?src=blog_pip">Try Live Product &rarr;</a>',
      '      <button class="pip-expand-btn" id="pipExpandBtn" type="button">Expand</button>',
      '    </div>',
      '  </div>',
      '</div>',
      '<div class="pip-modal-backdrop" id="pipModalBackdrop">',
      '  <div class="pip-modal" role="dialog" aria-label="FieldZenPro 5-Step Workflow Tour">',
      '    <div class="pip-modal-head">',
      '      <h3>FieldZenPro &mdash; Complete Customer &rarr; Dispatch &rarr; Tech &rarr; Invoice &rarr; QuickBooks Flow</h3>',
      '      <button class="pip-icon-btn" id="pipModalClose" type="button" title="Close modal">&times;</button>',
      '    </div>',
      '    <div class="pip-modal-tabs">',
      '      <button class="pip-tab active" data-mch="0" type="button">1. Customer &amp; Job</button>',
      '      <button class="pip-tab" data-mch="1" type="button">2. Dispatch Board</button>',
      '      <button class="pip-tab" data-mch="2" type="button">3. Tech &amp; Offline</button>',
      '      <button class="pip-tab" data-mch="3" type="button">4. Invoice &amp; PDF</button>',
      '      <button class="pip-tab" data-mch="4" type="button">5. QuickBooks Sync</button>',
      '    </div>',
      '    <div class="pip-modal-stage">',
      '      <canvas id="pipModalCanvas" width="820" height="460"></canvas>',
      '    </div>',
      '    <div class="pip-modal-foot">',
      '      <p id="pipModalCaption">No signup wall: test FieldZenPro immediately with preloaded jobs, Offline Mode, and QuickBooks CSV/IIF exports.</p>',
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
      shadow.getElementById('seg3'),
      shadow.getElementById('seg4')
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
    var CH_KEYS = [
      ['pip_chapter_0_customer', 'Chapter 1: Create Customer & Job'],
      ['pip_chapter_1_dispatch', 'Chapter 2: Weekly Dispatch Board'],
      ['pip_chapter_2_truck_offline', 'Chapter 3: Technician & Offline Mode'],
      ['pip_chapter_3_invoice', 'Chapter 4: 1-Tap Invoice & PDF'],
      ['pip_chapter_4_quickbooks', 'Chapter 5: QuickBooks Sync']
    ];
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
      if (!state.minimized) drawFrame(ctx, canvas.width, canvas.height, state.chapter, 0);
      if (state.modalOpen) drawFrame(modalCtx, modalCanvas.width, modalCanvas.height, state.chapter, 0);
      ensureLoop();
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
      ensureLoop();
    });
    minBtn.addEventListener('click', function () {
      state.minimized = true;
      syncVisibility();
    });
    closeBtn.addEventListener('click', function () {
      track('pip_close', 'Closed the video', 1, 0); flush(true);
      sessionStorage.setItem('fzp_pip_dismissed', '1');
      state.playing = false;
      if (rafId) { cancelAnimationFrame(rafId); rafId = 0; }
      host.remove();
    });
    playBtn.addEventListener('click', function () {
      track('pip_play_pause', 'Play / pause', 1, 0);
      state.playing = !state.playing;
      playBtn.innerHTML = state.playing ? '&#10074;&#10074;' : '&#9654;';
      ensureLoop();
    });

    function openModal() {
      track('pip_expand_modal', 'Expanded the walkthrough', 1, 0);
      state.modalOpen = true;
      modalBackdrop.classList.add('open');
      var progNow = Math.min(1, state.elapsed / CHAPTERS[state.chapter].duration);
      drawFrame(modalCtx, modalCanvas.width, modalCanvas.height, state.chapter, progNow);
      ensureLoop();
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
            ensureLoop();
            return state.pipVideo.requestPictureInPicture();
          }).catch(function () { openModal(); });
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

    function drawCursor(c, x, y) {
      c.fillStyle = '#F97316';
      c.beginPath(); c.arc(x, y, 6, 0, Math.PI * 2); c.fill();
      c.strokeStyle = '#FFFFFF'; c.lineWidth = 1.6;
      c.beginPath(); c.arc(x, y, 6, 0, Math.PI * 2); c.stroke();
      c.lineWidth = 1;
    }

    function drawFrame(c, w, h, chIdx, prog) {
      var s = w / 560;
      c.save();
      c.scale(s, s);
      var W = 560, H = Math.round(h / s);
      var lerp = function (p, q, t) { return p + (q - p) * Math.max(0, Math.min(1, t)); };

      // App shell
      c.fillStyle = '#F8FAFC';
      c.fillRect(0, 0, W, H);

      // Left sidebar
      c.fillStyle = '#FFFFFF';
      c.fillRect(0, 0, 114, H);
      c.strokeStyle = '#E2E8F0';
      c.beginPath(); c.moveTo(114, 0); c.lineTo(114, H); c.stroke();

      roundRect(c, 10, 10, 18, 18, 5, '#1E3A8A');
      c.fillStyle = '#1E3A8A'; c.font = '800 11px Inter, sans-serif'; c.fillText('Field', 33, 23);
      c.fillStyle = '#F97316'; c.fillText('Zen', 60, 23);
      c.fillStyle = '#1E3A8A'; c.fillText('Pro', 81, 23);

      var navItems = ['1-Screen HQ', 'Dispatch', 'Truck Mode', 'Customers', 'Invoices & QB'];
      var activeNav = chIdx === 0 ? 3 : (chIdx === 1 ? 1 : (chIdx === 2 ? 2 : 4));
      for (var i = 0; i < navItems.length; i++) {
        var ny = 40 + i * 26;
        if (i === activeNav) {
          roundRect(c, 7, ny, 100, 22, 6, '#EFF6FF', '#BFDBFE');
          c.fillStyle = '#1E3A8A'; c.font = '700 9.5px Inter, sans-serif';
        } else {
          c.fillStyle = '#475569'; c.font = '500 9.5px Inter, sans-serif';
        }
        c.fillText(navItems[i], 14, ny + 14);
      }

      // Workflow stepper ribbon at bottom of sidebar
      roundRect(c, 8, H - 56, 98, 44, 8, '#FFF7ED', '#FED7AA');
      c.fillStyle = '#9A3412'; c.font = '800 8px Inter, sans-serif';
      c.fillText('WORKFLOW STEP', 15, H - 41);
      c.fillStyle = '#0F172A'; c.font = '800 11px Inter, sans-serif';
      c.fillText('Step ' + (chIdx + 1) + ' of 5', 15, H - 24);

      // Top bar
      c.fillStyle = '#FFFFFF';
      c.fillRect(115, 0, W - 115, 34);
      c.strokeStyle = '#E2E8F0';
      c.beginPath(); c.moveTo(115, 34); c.lineTo(W, 34); c.stroke();

      if (chIdx === 0) {
        // STEP 1: Create Customer & Work Order (Searchable Dropdown + 1-Click CSV)
        c.fillStyle = '#0F172A'; c.font = '800 12.5px Inter, sans-serif';
        c.fillText('Step 1: Search / Create Customer & New Job', 128, 22);
        roundRect(c, 428, 7, 120, 20, 6, '#EFF6FF', '#BFDBFE');
        c.fillStyle = '#1E3A8A'; c.font = '700 9px Inter, sans-serif';
        c.fillText('1-Click Import CSV', 442, 20);

        roundRect(c, 128, 44, 418, 266, 12, '#FFFFFF', '#CBD5E1');
        c.fillStyle = '#475569'; c.font = '700 9.5px Inter, sans-serif';
        c.fillText('1. CUSTOMER (SEARCHABLE DROPDOWN)', 144, 66);

        var selectedCust = prog > 0.44;
        roundRect(c, 144, 73, 386, 32, 8, selectedCust ? '#ECFDF5' : '#FFFFFF', selectedCust ? '#34D399' : '#1E3A8A');
        var qTyped = 'Oakridge Med'.slice(0, Math.min(12, Math.floor(prog * 32)));
        c.fillStyle = '#0F172A'; c.font = '700 10.5px Inter, sans-serif';
        c.fillText(selectedCust ? '\u2713 Oakridge Medical Plaza  \u00B7  (207) 555-0148' : ('Search: ' + qTyped + '|'), 156, 93);

        if (!selectedCust && prog > 0.14) {
          roundRect(c, 144, 108, 386, 62, 8, '#FFFFFF', '#93C5FD');
          roundRect(c, 148, 112, 378, 26, 6, '#EFF6FF');
          c.fillStyle = '#1E3A8A'; c.font = '800 10px Inter, sans-serif';
          c.fillText('Oakridge Medical Plaza \u2014 1402 Congress St, Portland, ME', 156, 128);
          c.fillStyle = '#64748B'; c.font = '600 9.5px Inter, sans-serif';
          c.fillText('+ Quick Create New Customer...', 156, 156);
        } else {
          c.fillStyle = '#475569'; c.font = '700 9.5px Inter, sans-serif';
          c.fillText('2. SERVICE NEEDED & CUSTOM EQUIPMENT FIELD', 144, 125);
          roundRect(c, 144, 132, 386, 34, 8, '#F8FAFC', '#CBD5E1');
          c.fillStyle = '#0F172A'; c.font = '600 10px Inter, sans-serif';
          c.fillText('Rooftop RTU #2 high-pressure trip; inspect condenser fan & capacitor', 154, 153);

          roundRect(c, 144, 174, 386, 30, 8, '#EFF6FF', '#BFDBFE');
          c.fillStyle = '#1E3A8A'; c.font = '700 9.5px Inter, sans-serif';
          c.fillText('Equipment / Serial: Carrier 7.5-Ton  \u00B7  SN-88412A', 154, 193);

          var jobCreated = prog > 0.78;
          roundRect(c, 144, 218, 386, 38, 9, jobCreated ? '#15803D' : '#F97316');
          c.fillStyle = '#FFFFFF'; c.font = '800 11.5px Inter, sans-serif';
          c.fillText(jobCreated ? '\u2713 Created WO-1041 \u2014 Ready on Dispatch Board!' : 'Create Work Order on 1 Screen \u2192', 206, 241);
        }

        var cx1 = prog < 0.44 ? lerp(280, 260, prog / 0.44) : lerp(260, 320, (prog - 0.44) / 0.4);
        var cy1 = prog < 0.44 ? lerp(90, 125, prog / 0.44) : lerp(125, 236, (prog - 0.44) / 0.4);
        drawCursor(c, cx1, cy1);

      } else if (chIdx === 1) {
        // STEP 2: Weekly Dispatch Board (Drag & Drop to Tech + Build Week)
        c.fillStyle = '#0F172A'; c.font = '800 12.5px Inter, sans-serif';
        c.fillText('Step 2: Drag onto Schedule & Assign Technician', 128, 22);

        var built = prog > 0.82;
        roundRect(c, 450, 7, 96, 20, 6, built ? '#15803D' : '#F97316');
        c.fillStyle = '#FFFFFF'; c.font = '700 9.5px Inter, sans-serif';
        c.fillText(built ? '\u2713 Dispatched' : '\u26A1 Build Week', 462, 20);

        var colTop = 44, colH = 262, qx = 126, qw = 82, dx0 = 212, dw = 65, gap = 4;
        var dayNames = ['MON', 'TUE', 'WED', 'THU', 'FRI'];
        var dragging = prog > 0.22 && prog < 0.58;
        var dropped = prog >= 0.58;

        roundRect(c, qx, colTop, qw, colH, 8, '#FFFBF5', '#FED7AA');
        c.fillStyle = '#9A3412'; c.font = '800 8px Inter, sans-serif';
        c.fillText('QUEUE', qx + 8, colTop + 14);

        for (var di = 0; di < 5; di++) {
          var dcx = dx0 + di * (dw + gap);
          var hot = dragging && di === 0;
          roundRect(c, dcx, colTop, dw, colH, 8, hot ? '#EFF6FF' : '#F8FAFC', hot ? '#1E3A8A' : '#E2E8F0');
          c.fillStyle = '#334155'; c.font = '800 8.5px Inter, sans-serif';
          c.fillText(dayNames[di], dcx + 8, colTop + 14);
        }

        var drawCard = function (x, y, w, wo, cust, tech, pri) {
          roundRect(c, x, y, w, 44, 7, '#FFFFFF', pri ? '#F97316' : '#93C5FD');
          c.fillStyle = '#1E3A8A'; c.font = '700 8px monospace'; c.fillText(wo, x + 6, y + 13);
          c.fillStyle = '#0F172A'; c.font = '800 8.8px Inter, sans-serif'; c.fillText(cust, x + 6, y + 25);
          c.fillStyle = pri ? '#C2410C' : '#15803D'; c.font = '700 7.8px Inter, sans-serif'; c.fillText(tech, x + 6, y + 37);
        };

        var colX = function (idx2) { return dx0 + idx2 * (dw + gap) + 4; };
        drawCard(colX(1), colTop + 22, dw - 8, 'WO-1043', 'Pine Bakery', 'Dave T.', false);
        drawCard(colX(2), colTop + 22, dw - 8, 'WO-1044', 'Westbrook', 'Sarah K.', false);

        if (!dropped && !dragging) {
          drawCard(qx + 4, colTop + 22, qw - 8, 'WO-1041', 'Oakridge', 'Unassigned', true);
        }
        if (!built) {
          drawCard(qx + 4, colTop + (dropped ? 22 : 72), qw - 8, 'WO-1045', 'Harbor Grill', 'Unassigned', true);
        } else {
          drawCard(colX(3), colTop + 22, dw - 8, 'WO-1045', 'Harbor Grill', 'Mike R.', false);
        }
        if (dropped) {
          drawCard(colX(0), colTop + 22, dw - 8, 'WO-1041', 'Oakridge', 'Mike R. \u2713', false);
        }

        var curX = qx + 40, curY = colTop + 42;
        if (dragging) {
          var td = (prog - 0.22) / 0.36;
          curX = lerp(qx + 40, colX(0) + 28, td);
          curY = lerp(colTop + 42, colTop + 42, td);
          drawCard(curX - 30, curY - 18, qw - 8, 'WO-1041', 'Oakridge', 'Assign Mike', true);
        } else if (dropped) {
          curX = lerp(colX(0) + 28, 490, (prog - 0.58) / 0.3);
          curY = lerp(colTop + 42, 18, (prog - 0.58) / 0.3);
        }
        if (dropped) {
          roundRect(c, 212, colTop + colH - 28, 334, 22, 7, '#DCFCE7', '#86EFAC');
          c.fillStyle = '#15803D'; c.font = '800 9px Inter, sans-serif';
          c.fillText('\u2713 WO-1041 assigned to Tech Mike Reynolds (Monday 9:00 AM)', 222, colTop + colH - 14);
        }
        drawCursor(c, curX, curY);

      } else if (chIdx === 2) {
        // STEP 3: Technician Truck Simple View & Offline Basement Mode
        c.fillStyle = '#0F172A'; c.font = '800 12.5px Inter, sans-serif';
        c.fillText('Step 3: Technician Truck View + Offline Basement Sync', 128, 22);

        var synced = prog > 0.78;
        roundRect(c, 128, 42, 418, 28, 8, synced ? '#DCFCE7' : '#FEF3C7', synced ? '#86EFAC' : '#F59E0B');
        c.fillStyle = synced ? '#15803D' : '#92400E'; c.font = '800 9.5px Inter, sans-serif';
        c.fillText(
          synced
            ? '\u2713 SIGNAL BACK \u2014 Sent 2 saved offline updates to the office!'
            : '\u26A1 OFFLINE BASEMENT MODE (0 Bars) \u2014 Saving right on the phone',
          140,
          60
        );

        roundRect(c, 128, 78, 418, 232, 12, '#FFFFFF', '#CBD5E1');
        c.fillStyle = '#1E3A8A'; c.font = '800 10.5px monospace';
        c.fillText('TECH: MIKE REYNOLDS  |  STOP #1  |  WO-1041', 144, 100);
        c.fillStyle = '#0F172A'; c.font = '800 15px Inter, sans-serif';
        c.fillText('Oakridge Medical Plaza \u2014 RTU #2 Repair', 144, 122);
        c.fillStyle = '#475569'; c.font = '600 10.5px Inter, sans-serif';
        c.fillText('1402 Congress St, Portland, ME  |  (207) 555-0148', 144, 140);

        var s1 = prog > 0.25;
        var s2 = prog > 0.52;
        roundRect(c, 144, 156, 186, 46, 10, s1 ? '#DCFCE7' : '#1E3A8A', s1 ? '#15803D' : null);
        c.fillStyle = s1 ? '#15803D' : '#FFFFFF'; c.font = '800 11px Inter, sans-serif';
        c.fillText(s1 ? '\u2713 Checked In (Saved)' : '1. GPS Check-In', 162, 183);

        roundRect(c, 342, 156, 188, 46, 10, s2 ? '#DCFCE7' : '#F8FAFC', s2 ? '#15803D' : '#CBD5E1');
        c.fillStyle = s2 ? '#15803D' : '#0F172A'; c.font = '800 11px Inter, sans-serif';
        c.fillText(s2 ? '\u2713 3/3 Safety Passed' : '2. Safety Checklist', 362, 183);

        roundRect(c, 144, 214, 386, 44, 10, synced ? '#15803D' : '#F97316');
        c.fillStyle = '#FFFFFF'; c.font = '800 12px Inter, sans-serif';
        c.fillText(synced ? '\u2713 Stop Completed & Synced to Office!' : '3. Complete Stop & Generate Invoice \u2192', 205, 240);

      } else if (chIdx === 3) {
        // STEP 4: 1-Tap FieldZenPro Branded PDF Invoice & Customer Pay Link
        c.fillStyle = '#0F172A'; c.font = '800 12.5px Inter, sans-serif';
        c.fillText('Step 4: FieldZenPro PDF Invoice & Instant Pay Link', 128, 22);

        // Left PDF Sheet Preview
        roundRect(c, 128, 44, 242, 266, 10, '#FFFFFF', '#CBD5E1');
        c.fillStyle = '#1E3A8A'; c.font = '800 14px Inter, sans-serif'; c.fillText('FieldZenPro', 142, 68);
        c.fillStyle = '#64748B'; c.font = '600 8.5px Inter, sans-serif'; c.fillText('SERVICE INVOICE  \u00B7  INV-2026-1041', 142, 82);
        roundRect(c, 142, 92, 214, 18, 4, '#1E3A8A');
        c.fillStyle = '#FFFFFF'; c.font = '700 8.5px Inter, sans-serif';
        c.fillText('BILL TO: OAKRIDGE MEDICAL PLAZA', 150, 104);

        c.fillStyle = '#0F172A'; c.font = '600 9px Inter, sans-serif';
        c.fillText('1. RTU #2 Diagnostic & Service Labor', 142, 128);
        c.fillText('$225.00', 314, 128);
        c.fillText('2. Dual Run Capacitor 45/5 MFD', 142, 146);
        c.fillText('$115.00', 314, 146);
        c.fillStyle = '#64748B';
        c.fillText('Sales Tax (5.5%)', 142, 164);
        c.fillText('$18.70', 318, 164);

        roundRect(c, 142, 178, 214, 28, 6, '#EFF6FF', '#BFDBFE');
        c.fillStyle = '#1E3A8A'; c.font = '800 11px Inter, sans-serif';
        c.fillText('TOTAL DUE: $358.70', 152, 196);

        var paid = prog > 0.65;
        // Right action column
        roundRect(c, 380, 44, 166, 266, 10, '#FFFFFF', '#CBD5E1');
        c.fillStyle = '#0F172A'; c.font = '800 11px Inter, sans-serif';
        c.fillText('Collect Payment', 394, 68);

        roundRect(c, 392, 82, 142, 34, 8, '#1E3A8A');
        c.fillStyle = '#FFFFFF'; c.font = '700 10px Inter, sans-serif';
        c.fillText('Text Pay Link (SMS)', 412, 103);

        roundRect(c, 392, 124, 142, 34, 8, '#F8FAFC', '#CBD5E1');
        c.fillStyle = '#0F172A';
        c.fillText('Download PDF', 424, 145);

        roundRect(c, 392, 174, 142, 68, 9, paid ? '#DCFCE7' : '#FFF7ED', paid ? '#86EFAC' : '#FED7AA');
        c.fillStyle = paid ? '#15803D' : '#9A3412'; c.font = '800 10px Inter, sans-serif';
        c.fillText(paid ? '\u2713 PAID ONLINE' : 'Awaiting Card Tap...', 404, 198);
        c.fillStyle = '#334155'; c.font = '600 9px Inter, sans-serif';
        c.fillText(paid ? 'Card Auth #89234' : 'Link opened on phone', 404, 216);

      } else {
        // STEP 5: 1-Click QuickBooks Online CSV & QuickBooks Desktop IIF Sync
        c.fillStyle = '#0F172A'; c.font = '800 12.5px Inter, sans-serif';
        c.fillText('Step 5: 1-Click QuickBooks Accounting Sync', 128, 22);

        roundRect(c, 128, 44, 418, 266, 12, '#FFFFFF', '#CBD5E1');
        c.fillStyle = '#15803D'; c.font = '800 10px Inter, sans-serif';
        c.fillText('WEEKLY ACCOUNTING & QUICKBOOKS EXPORT HUB (2026)', 144, 66);

        // KPI boxes
        roundRect(c, 144, 78, 122, 54, 9, '#EFF6FF', '#BFDBFE');
        c.fillStyle = '#64748B'; c.font = '700 8.5px Inter, sans-serif'; c.fillText('LABOR INCOME', 154, 94);
        c.fillStyle = '#1E3A8A'; c.font = '800 14px Inter, sans-serif'; c.fillText('$4,280.00', 154, 118);

        roundRect(c, 276, 78, 122, 54, 9, '#FFF7ED', '#FED7AA');
        c.fillStyle = '#64748B'; c.font = '700 8.5px Inter, sans-serif'; c.fillText('PARTS & MATERIALS', 286, 94);
        c.fillStyle = '#C2410C'; c.font = '800 14px Inter, sans-serif'; c.fillText('$1,640.00', 286, 118);

        roundRect(c, 408, 78, 122, 54, 9, '#ECFDF5', '#A7F3D0');
        c.fillStyle = '#64748B'; c.font = '700 8.5px Inter, sans-serif'; c.fillText('PAID INVOICES', 418, 94);
        c.fillStyle = '#15803D'; c.font = '800 14px Inter, sans-serif'; c.fillText('18 Synced', 418, 118);

        var qbDone = prog > 0.48;
        roundRect(c, 144, 146, 188, 42, 9, qbDone ? '#15803D' : '#047857');
        c.fillStyle = '#FFFFFF'; c.font = '800 10.5px Inter, sans-serif';
        c.fillText(qbDone ? '\u2713 QBO Invoices .CSV Ready' : 'QuickBooks Online (.CSV)', 162, 171);

        roundRect(c, 342, 146, 188, 42, 9, '#F0FDF4', '#86EFAC');
        c.fillStyle = '#15803D'; c.font = '800 10.5px Inter, sans-serif';
        c.fillText('QuickBooks Desktop (.IIF)', 362, 171);

        roundRect(c, 144, 202, 386, 88, 10, '#F8FAFC', '#CBD5E1');
        c.fillStyle = '#0F172A'; c.font = '700 9.5px monospace';
        c.fillText('*InvoiceNo,*Customer,*InvoiceDate,*ItemAmount,*TaxCode', 156, 224);
        c.fillStyle = '#1E3A8A';
        c.fillText('INV-2026-1041,Oakridge Medical Plaza,12/20/2026,358.70,TAX', 156, 242);
        c.fillText('INV-2026-1042,Harbor View Cold Storage,12/20/2026,485.00,NON', 156, 258);
        c.fillStyle = '#15803D'; c.font = '800 9.5px Inter, sans-serif';
        c.fillText('\u2713 Zero double-entry \u2014 AR, Labor, Parts & Sales Tax mapped!', 156, 278);

        drawCursor(c, lerp(300, 230, Math.min(1, prog * 2)), lerp(230, 168, Math.min(1, prog * 2)));
      }

      c.restore();
    }

    var watchAcc = 0;
    var rafId = 0;
    function shouldAnimate() {
      return document.body.contains(host) &&
        document.visibilityState === 'visible' &&
        state.playing &&
        (!state.minimized || state.modalOpen || !!state.pipVideo);
    }
    function ensureLoop() {
      if (!rafId && shouldAnimate()) {
        state.lastTs = performance.now();
        rafId = requestAnimationFrame(tick);
      }
    }
    document.addEventListener('visibilitychange', function () {
      if (document.visibilityState === 'visible') ensureLoop();
    });
    function tick(now) {
      rafId = 0;
      if (!document.body.contains(host)) return;
      var dt = Math.min(100, Math.max(0, now - state.lastTs));
      state.lastTs = now;

      var ch = CHAPTERS[state.chapter];
      if (state.playing && (!state.minimized || state.modalOpen || state.pipVideo)) {
        state.elapsed += dt;
        if (document.visibilityState === 'visible') {
          watchAcc += dt;
          if (watchAcc >= 1000) {
            var wsec = Math.floor(watchAcc / 1000);
            watchAcc -= wsec * 1000;
            track(CH_KEYS[state.chapter][0], CH_KEYS[state.chapter][1] + ' (watch time)', 0, wsec);
          }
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
      if (shouldAnimate()) {
        rafId = requestAnimationFrame(tick);
      }
    }
    if (!state.minimized) {
      drawFrame(ctx, canvas.width, canvas.height, state.chapter, 0);
    }
    ensureLoop();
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
