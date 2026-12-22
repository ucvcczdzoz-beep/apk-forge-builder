/* Video Player Settings của app: chạy trong mọi khung (kể cả iframe player) */
(function () {
  'use strict';
  if (window.__apkPS) return;
  window.__apkPS = 1;

  var KEY = 'apk_player_settings';
  var DEF = { unified: true, swipe: true, rate: 1, loop: false, resume: true, skipIntro: 0, autoNext: false, skipOutro: 0, keepAwake: false, fit: '', zoom: 100, flip: false, rotate: false, bright: 100, contrast: 100, sat: 100, warm: 0, boost: 100, bass: 0 };
  var cfg = {}, k;
  for (k in DEF) cfg[k] = DEF[k];
  try { var old = JSON.parse(localStorage.getItem(KEY) || '{}'); for (k in DEF) if (typeof old[k] === typeof DEF[k]) cfg[k] = old[k]; } catch (e) {}
  var save = function () { try { localStorage.setItem(KEY, JSON.stringify(cfg)); } catch (e) {} };

  var video = null, gear = null, panel = null, body = null, note = null, tab = 'play';
  var ab = { a: null, b: null }, sleepAt = 0, sleepMin = 0, hideT = 0, lastSave = 0;
  var seen = new WeakSet(), styled = new WeakSet(), audio = new WeakMap(), ac = null;

  function el(tag, css, text) { var e = document.createElement(tag); if (css) e.style.cssText = css; if (text != null) e.textContent = text; return e; }
  function native(on) { try { if (window.ApkNative && ApkNative.setPanelOpen) ApkNative.setPanelOpen(!!on); } catch (e) {} }

  function findVideo() {
    var list = document.querySelectorAll('video'), best = null, score = 0;
    for (var i = 0; i < list.length; i++) {
      var v = list[i], r = v.getBoundingClientRect();
      if (r.width < 200 || r.height < 110) continue;
      var s = r.width * r.height * (v.paused ? 1 : 4);
      if (s > score) { score = s; best = v; }
    }
    return best;
  }

  /* ---------- áp dụng thiết lập: chỉ đụng vào video khi giá trị khác mặc định ---------- */
  function apply(v) {
    if (!v) return;
    var f = [];
    if (cfg.bright !== 100) f.push('brightness(' + cfg.bright + '%)');
    if (cfg.contrast !== 100) f.push('contrast(' + cfg.contrast + '%)');
    if (cfg.sat !== 100) f.push('saturate(' + cfg.sat + '%)');
    if (cfg.warm) f.push('sepia(' + cfg.warm + '%)');
    var t = [];
    if (cfg.zoom !== 100) t.push('scale(' + cfg.zoom / 100 + ')');
    if (cfg.flip) t.push('scaleX(-1)');
    if (cfg.rotate) t.push('rotate(180deg)');
    var changed = f.length || t.length || cfg.fit;
    if (changed || styled.has(v)) {
      v.style.filter = f.join(' ');
      v.style.transform = t.join(' ');
      v.style.objectFit = cfg.fit;
      if (changed) styled.add(v); else styled.delete(v);
    }
  }
  function applyRate(v) { if (v && cfg.rate !== 1 && v.playbackRate !== cfg.rate && v.playbackRate !== 2) v.playbackRate = cfg.rate; }
  function setRate(r) { cfg.rate = r; save(); if (video) video.playbackRate = r; }

  /* ---------- âm thanh ---------- */
  // Web Audio làm câm tiếng nếu nguồn khác tên miền và không có CORS, nên chỉ bật với blob: (HLS) hoặc cùng tên miền
  function canBoost(v) {
    var s = v && v.currentSrc;
    if (!s || !(window.AudioContext || window.webkitAudioContext)) return false;
    if (/^(blob:|data:)/.test(s)) return true;
    try { return new URL(s, location.href).origin === location.origin; } catch (e) { return false; }
  }
  function applyAudio(v) {
    var n = v && audio.get(v);
    if (!n) {
      if ((cfg.boost === 100 && !cfg.bass) || !canBoost(v)) return;
      try {
        ac = ac || new (window.AudioContext || window.webkitAudioContext)();
        if (ac.state !== 'running') { ac.resume(); if (ac.state !== 'running') { setTimeout(function () { if (ac.state === 'running') applyAudio(v); }, 250); return; } }
        n = { bass: ac.createBiquadFilter(), gain: ac.createGain() };
        n.bass.type = 'lowshelf'; n.bass.frequency.value = 180;
        var comp = ac.createDynamicsCompressor(); // hạn chế rè khi khuếch đại
        ac.createMediaElementSource(v).connect(n.bass);
        n.bass.connect(n.gain); n.gain.connect(comp); comp.connect(ac.destination);
        audio.set(v, n);
      } catch (e) { return; }
    }
    n.gain.gain.value = cfg.boost / 100;
    n.bass.gain.value = cfg.bass;
  }

  /* ---------- theo dõi từng video ---------- */
  function posKey(v) { return 'apk_pos:' + location.pathname + location.search + ':' + Math.round(v.duration); }
  function started(v) {
    if (!isFinite(v.duration) || v.duration < 120) return;
    var at = 0;
    try { if (cfg.resume) at = Number(localStorage.getItem(posKey(v))) || 0; } catch (e) {}
    if (at > 15 && at < v.duration - 30) { if (v.currentTime < at) v.currentTime = at; }
    else if (cfg.skipIntro && v.currentTime < cfg.skipIntro) v.currentTime = cfg.skipIntro;
  }
  function hook(v) {
    if (seen.has(v)) return;
    seen.add(v);
    var needStart = true, outroTried = false;
    var begin = function () { if (needStart && v.duration) { needStart = false; started(v); } };
    v.addEventListener('emptied', function () { needStart = true; ab.a = ab.b = null; });
    v.addEventListener('playing', function () { begin(); applyRate(v); apply(v); applyAudio(v); if (ac) ac.resume(); });
    v.addEventListener('timeupdate', function () {
      if (ab.b !== null && v === video && v.currentTime >= ab.b) v.currentTime = ab.a;
      if (!outroTried && cfg.skipOutro && isFinite(v.duration) && v.duration >= 300 && v.duration - v.currentTime <= cfg.skipOutro) { outroTried = true; goNext(); }
      var now = Date.now();
      if (needStart || now - lastSave < 5000 || !isFinite(v.duration) || v.duration < 120) return;
      lastSave = now;
      try {
        if (v.currentTime > v.duration - 30) localStorage.removeItem(posKey(v));
        else if (v.currentTime > 15) localStorage.setItem(posKey(v), String(Math.floor(v.currentTime)));
      } catch (e) {}
    });
    v.addEventListener('ended', function () { if (cfg.loop) { v.currentTime = 0; v.play(); } else if (cfg.autoNext && !outroTried) { outroTried = true; goNext(); } });
  }

  /* ---------- tập tiếp theo: bấm nút "Tập sau" có sẵn trên trang; nút bị khóa (tập cuối) thì bỏ qua ---------- */
  function goNext() {
    var list = document.querySelectorAll('a,button');
    for (var i = 0; i < list.length; i++) {
      var n = list[i], t = (n.textContent || '').replace(/\s+/g, ' ').trim();
      if (t.length > 40 || !/Tập sau/.test(t)) continue;
      if (n.disabled || n.getAttribute('aria-disabled') === 'true') continue;
      if (n.tagName === 'A' && !n.getAttribute('href')) continue;
      var r = n.getBoundingClientRect();
      if (r.width < 2 || r.height < 2) continue;   // nút đang ẩn
      n.click();
      return true;
    }
    return false;
  }

  /* ---------- giữ màn hình sáng khi đang phát (Screen Wake Lock, chỉ dùng nếu WebView hỗ trợ) ---------- */
  var wake = null, wakeBusy = false;
  function keepAwake() {
    var want = !!(cfg.keepAwake && video && !video.paused && navigator.wakeLock);
    if (want && !wake && !wakeBusy) {
      wakeBusy = true;
      navigator.wakeLock.request('screen').then(function (s) {
        wake = s;
        s.addEventListener('release', function () { if (wake === s) wake = null; });
      }).catch(function () {}).then(function () { wakeBusy = false; });
    } else if (!want && wake) {
      var s = wake; wake = null;
      s.release().catch(function () {});
    }
  }

  /* ---------- giao diện ---------- */
  var BTN = 'border:0;border-radius:10px;padding:8px 11px;margin:0;font:600 13px sans-serif;line-height:1.2;color:#fff;cursor:pointer;touch-action:manipulation;';
  function btn(label, on, fn) {
    var b = el('button', BTN + 'background:' + (on ? '#2f8cff' : 'rgba(255,255,255,.12)'), label);
    b.type = 'button';
    b.onclick = fn;
    return b;
  }
  function row(title) {
    var w = el('div', 'padding:9px 0;border-bottom:1px solid rgba(255,255,255,.1)');
    w.appendChild(el('div', 'font:600 13px sans-serif;color:#cfd6e6;margin-bottom:7px', title));
    var box = el('div', 'display:flex;flex-wrap:wrap;gap:6px;align-items:center');
    w.appendChild(box); body.appendChild(w);
    return box;
  }
  function options(title, list, cur, fn) {
    var box = row(title);
    list.forEach(function (o) { box.appendChild(btn(o[1], cur === o[0], function () { fn(o[0]); draw(); })); });
  }
  function onOff(title, key) { options(title, [[true, 'Bật'], [false, 'Tắt']], cfg[key], function (x) { cfg[key] = x; save(); apply(video); }); }
  function slider(title, key, min, max, step, unit, after) {
    var box = row(title), out = el('span', 'font:700 13px sans-serif;color:#fff;min-width:48px;text-align:right', cfg[key] + unit);
    var r = el('input', 'flex:1;min-width:0;accent-color:#2f8cff');
    r.type = 'range'; r.min = min; r.max = max; r.step = step; r.value = cfg[key];
    r.oninput = function () { cfg[key] = Number(r.value); out.textContent = cfg[key] + unit; save(); after(video); };
    box.appendChild(r); box.appendChild(out);
  }
  function mmss(t) { var m = Math.floor(t / 60), s = Math.floor(t % 60); return m + ':' + (s < 10 ? '0' : '') + s; }
  function seek(d) { if (video && isFinite(video.duration)) video.currentTime = Math.max(0, Math.min(video.duration, video.currentTime + d)); }

  function draw() {
    if (!panel) return;
    var top = body.scrollTop;
    body.textContent = '';
    Array.prototype.forEach.call(panel.querySelectorAll('[data-tab]'), function (b) { b.style.background = b.getAttribute('data-tab') === tab ? '#2f8cff' : 'rgba(255,255,255,.12)'; });
    if (tab === 'play') {
      options('Tốc độ', [0.5, 0.75, 1, 1.25, 1.5, 1.75, 2, 2.5, 3].map(function (x) { return [x, x + 'x']; }), cfg.rate, setRate);
      var j = row('Tua nhanh');
      [[-30, '−30s'], [-5, '−5s'], [5, '+5s'], [30, '+30s'], [85, 'Qua OP +85s']].forEach(function (o) { j.appendChild(btn(o[1], false, function () { seek(o[0]); })); });
      var l = row('Lặp đoạn A–B');
      l.appendChild(btn(ab.a === null ? 'Đặt A' : 'A ' + mmss(ab.a), ab.a !== null, function () { if (video) { ab.a = video.currentTime; ab.b = null; draw(); } }));
      l.appendChild(btn(ab.b === null ? 'Đặt B' : 'B ' + mmss(ab.b), ab.b !== null, function () { if (video && ab.a !== null && video.currentTime > ab.a + 1) { ab.b = video.currentTime; draw(); } }));
      l.appendChild(btn('Xóa', false, function () { ab.a = ab.b = null; draw(); }));
      options('Player chung của app', [[true, 'Bật'], [false, 'Tắt']], cfg.unified, function (x) { cfg.unified = x; save(); setTimeout(tick, 0); });
      onOff('Vuốt chỉnh độ sáng (trái) / âm lượng (phải) khi toàn màn hình', 'swipe');
      onOff('Lặp lại video', 'loop');
      onOff('Nhớ vị trí đang xem', 'resume');
      options('Tự bỏ qua đoạn đầu', [[0, 'Tắt'], [30, '30s'], [60, '60s'], [85, '85s'], [90, '90s']], cfg.skipIntro, function (x) { cfg.skipIntro = x; save(); });
      options('Hẹn giờ tạm dừng' + (sleepAt ? ' (còn ' + Math.max(1, Math.ceil((sleepAt - Date.now()) / 60000)) + ' phút)' : ''), [[0, 'Tắt'], [15, '15p'], [30, '30p'], [45, '45p'], [60, '60p']], sleepMin, function (x) { sleepMin = x; sleepAt = x ? Date.now() + x * 60000 : 0; });
      onOff('Tự chuyển tập sau khi hết phim', 'autoNext');
      options('Bỏ qua ED (sang tập sau khi còn lại)', [[0, 'Tắt'], [60, '60s'], [90, '90s'], [120, '120s']], cfg.skipOutro, function (x) { cfg.skipOutro = x; save(); });
      onOff('Giữ màn hình sáng khi đang phát', 'keepAwake');
    } else if (tab === 'video') {
      var jw = null, levels = [];
      try { jw = window.jwplayer && window.jwplayer(); levels = (jw && jw.getQualityLevels && jw.getQualityLevels()) || []; } catch (e) {}
      if (levels.length > 1) options('Chất lượng', levels.map(function (q, i) { return [i, q.label || String(i + 1)]; }), jw.getCurrentQuality(), function (i) { jw.setCurrentQuality(i); });
      options('Khung hình', [['', 'Gốc'], ['contain', 'Vừa'], ['cover', 'Lấp đầy'], ['fill', 'Kéo giãn']], cfg.fit, function (x) { cfg.fit = x; save(); apply(video); });
      slider('Phóng to', 'zoom', 100, 200, 5, '%', apply);
      slider('Độ sáng', 'bright', 50, 150, 5, '%', apply);
      slider('Tương phản', 'contrast', 50, 150, 5, '%', apply);
      slider('Độ bão hòa', 'sat', 0, 200, 5, '%', apply);
      slider('Lọc ánh sáng xanh', 'warm', 0, 60, 5, '%', apply);
      onOff('Lật ngang', 'flip');
      onOff('Xoay 180°', 'rotate');
    } else {
      var m = row('Tiếng');
      m.appendChild(btn(video && video.muted ? 'Bật tiếng' : 'Tắt tiếng', !!(video && video.muted), function () { if (video) { video.muted = !video.muted; setTimeout(draw, 50); } }));
      if (video && (audio.get(video) || canBoost(video))) {
        slider('Khuếch đại âm lượng', 'boost', 100, 300, 10, '%', applyAudio);
        slider('Tăng âm trầm', 'bass', 0, 15, 1, ' dB', applyAudio);
      } else {
        row('Khuếch đại âm lượng').appendChild(el('span', 'font:13px sans-serif;color:#9aa3b8', 'Nguồn video này không hỗ trợ'));
      }
    }
    var reset = row('');
    reset.appendChild(btn('↺ Đặt lại mặc định', false, function () {
      for (var x in DEF) cfg[x] = DEF[x];
      ab.a = ab.b = null; sleepAt = 0; sleepMin = 0; save();
      if (video) { video.playbackRate = 1; apply(video); applyAudio(video); }
      draw();
    }));
    body.scrollTop = top;
  }

  function isolate(node) {
    node.setAttribute('data-apk-ps', '1');
    ['click', 'dblclick', 'pointerdown', 'pointerup', 'mousedown', 'mouseup', 'touchstart', 'touchend', 'keydown'].forEach(function (ev) {
      node.addEventListener(ev, function (e) { e.stopPropagation(); });
    });
  }
  function close() { if (panel) { panel.remove(); panel = body = null; native(false); peek(); } }
  function open() {
    if (panel) return close();
    panel = el('div', 'position:fixed;top:8px;right:8px;bottom:8px;width:min(340px,calc(100% - 16px));box-sizing:border-box;z-index:2147483600;display:flex;flex-direction:column;background:rgba(14,16,28,.95);border:1px solid rgba(90,160,255,.55);border-radius:18px;padding:10px 12px;text-align:left;color:#fff');
    isolate(panel);
    var head = el('div', 'display:flex;gap:6px;align-items:center;padding-bottom:4px');
    [['play', 'Phát'], ['video', 'Video'], ['audio', 'Âm thanh']].forEach(function (t) {
      var b = btn(t[1], false, function () { tab = t[0]; body.scrollTop = 0; draw(); });
      b.setAttribute('data-tab', t[0]); head.appendChild(b);
    });
    var x = btn('✕', false, close); x.style.marginLeft = 'auto'; head.appendChild(x);
    body = el('div', 'flex:1;min-height:0;overflow-y:auto;overscroll-behavior:contain');
    panel.appendChild(head); panel.appendChild(body);
    mount(panel); native(true); draw();
  }

  // Toàn màn hình chỉ vẽ phần tử nằm trong khối fullscreen nên phải chuyển nút và bảng vào đó
  function host() {
    var f = document.fullscreenElement || document.webkitFullscreenElement;
    return f && !/^(VIDEO|IFRAME)$/.test(f.tagName) ? f : (document.body || document.documentElement);
  }
  function mount(n) { if (n && n.parentNode !== host()) host().appendChild(n); }
  function peek() {
    if (!gear) return;
    gear.style.opacity = '1'; gear.style.pointerEvents = 'auto';
    clearTimeout(hideT);
    hideT = setTimeout(function () { gear.style.opacity = '0'; gear.style.pointerEvents = 'none'; }, 3500);
  }
  function tick() {
    var v = findVideo();
    if (v !== video) { video = v; hasMenu = false; entry && entry.remove(); entry = null; ab.a = ab.b = null; if (v) { hook(v); apply(v); applyRate(v); if (!v.paused) applyAudio(v); } if (panel) draw(); }
    if (sleepAt && Date.now() >= sleepAt) { sleepAt = 0; sleepMin = 0; if (video) video.pause(); if (panel) draw(); }
    keepAwake();
    if (!video || window.innerWidth < 280) { close(); removeUi(); if (gear) gear.style.display = 'none'; return; }
    if (syncUi()) { if (gear) gear.style.display = 'none'; mount(panel); return; }
    addEntry();
    mount(panel);
  }
  /* ---------- vuốt dọc khi toàn màn hình: nửa trái chỉnh độ sáng, nửa phải chỉnh âm lượng ---------- */
  var sw = null, hud = null, hudT = 0;
  var clamp = function (x) { return Math.max(0, Math.min(1, x)); };
  function fsEl() { return document.fullscreenElement || document.webkitFullscreenElement; }
  function readLevel(bright) {
    try {
      if (window.ApkNative && ApkNative.getBrightness) return clamp(bright ? ApkNative.getBrightness() : ApkNative.getVolume());
    } catch (e) {}
    return bright ? clamp((cfg.bright - 50) / 100) : (video.muted ? 0 : video.volume);
  }
  function writeLevel(bright, x) {
    try {
      if (window.ApkNative && ApkNative.setBrightness) {
        if (bright) ApkNative.setBrightness(x);
        else { ApkNative.setVolume(x); if (x > 0 && video.muted) video.muted = false; }
        return;
      }
    } catch (e) {}
    if (bright) { cfg.bright = Math.round(50 + x * 100); apply(video); }
    else { video.volume = x; video.muted = x === 0; }
  }
  function showHud(text) {
    if (!hud) hud = el('div', 'position:fixed;left:50%;top:16%;transform:translateX(-50%);z-index:2147483600;pointer-events:none;padding:9px 18px;border-radius:99px;background:rgba(0,0,0,.75);color:#fff;font:700 16px sans-serif;white-space:nowrap');
    hud.textContent = text;
    mount(hud);
    clearTimeout(hudT);
    hudT = setTimeout(function () { hud.remove(); }, 900);
  }
  function swipeStart(e) {
    sw = null;
    if (!cfg.swipe || !video || panel || !fsEl() || e.touches.length !== 1) return;
    if (e.target !== ui && e.target !== ctl && e.target && e.target.closest && e.target.closest('[data-apk-ps],button,a,input,select,textarea,[role="button"],[role="slider"],.vjs-control-bar,.jw-controlbar,.plyr__controls')) return;
    var t = e.touches[0];
    // Chừa mép trên (kéo thanh thông báo) và phần dưới (thanh tua)
    if (t.clientY < window.innerHeight * 0.12 || t.clientY > window.innerHeight * 0.8) return;
    sw = { x: t.clientX, y: t.clientY, bright: t.clientX < window.innerWidth / 2, on: false, from: 0 };
  }
  function swipeMove(e) {
    if (!sw) return;
    if (e.touches.length !== 1) { sw = null; return; }
    var t = e.touches[0], dx = t.clientX - sw.x, dy = t.clientY - sw.y;
    if (!sw.on) {
      if (Math.abs(dx) < 14 && Math.abs(dy) < 14) return;
      if (Math.abs(dy) < Math.abs(dx) * 1.5) { sw = null; return; } // vuốt ngang: để player xử lý
      sw.on = true; sw.from = readLevel(sw.bright); sw.y = t.clientY; dy = 0;
    }
    if (e.cancelable) e.preventDefault();
    e.stopPropagation();
    var x = clamp(sw.from - dy / (window.innerHeight * 0.7));
    writeLevel(sw.bright, x);
    showHud((sw.bright ? '☀ Độ sáng ' : '🔊 Âm lượng ') + Math.round(x * 100) + '%');
  }
  function swipeEnd(e) {
    if (sw && sw.on) { if (e.cancelable) e.preventDefault(); e.stopPropagation(); if (sw.bright) save(); }
    sw = null;
  }

  /* ---------- lệnh tua / x2 từ lớp native, chuyển tiếp vào iframe player ---------- */
  var heldVideo = null, heldRate = 1;
  function runCmd(name, val) {
    var v = findVideo();
    if (!v) return false;
    if (name === 'seek') {
      if (!isFinite(v.duration)) return false;
      v.currentTime = Math.max(0, Math.min(v.duration, v.currentTime + val));
      showHud((val > 0 ? '+' : '−') + Math.abs(val) + 's');
    } else if (val > 1) {
      if (heldVideo !== v) { heldVideo = v; heldRate = v.playbackRate || 1; }
      v.playbackRate = val;
      showHud('▶▶ x' + val);
    } else if (heldVideo) {
      heldVideo.playbackRate = heldRate;
      heldVideo = null;
    }
    return true;
  }
  function sendDown(name, val) {
    var frames = document.querySelectorAll('iframe');
    for (var i = 0; i < frames.length; i++) {
      try { frames[i].contentWindow.postMessage({ apkPsCmd: name, val: val }, '*'); } catch (e) {}
    }
    return frames.length > 0;
  }
  // Trả về true khi video không nằm ở khung này và lệnh đã được gửi xuống iframe
  window.__apkFrameCmd = function (name, val) { return findVideo() ? false : sendDown(name, val); };
  window.addEventListener('message', function (e) {
    var d = e.data;
    if (window.parent === window || e.source !== window.parent || !d || (d.apkPsCmd !== 'seek' && d.apkPsCmd !== 'rate') || !isFinite(d.val)) return;
    if (!runCmd(d.apkPsCmd, Number(d.val))) sendDown(d.apkPsCmd, d.val);
  });

  /* ---------- thêm mục "Tùy chỉnh" vào bảng Cài đặt của player ---------- */
  var entry = null, hasMenu = false;
  function addEntry() {
    if ((entry && entry.isConnected) || !video || !document.body) return;
    // JW Player: thêm nút vào thanh trên của menu cài đặt (cạnh nút ✕)
    var bar = document.querySelector('.jw-settings-topbar'), cog = document.querySelector('.jw-icon-settings');
    if (bar && cog && getComputedStyle(cog).display !== 'none') {
      entry = btn('⚙ Tùy chỉnh', false, function (e) { e.preventDefault(); if (!panel) open(); });
      entry.style.margin = '0 8px';
      entry.style.alignSelf = 'center';
      isolate(entry);
      var x = bar.querySelector('.jw-settings-close');
      bar.insertBefore(entry, x && x.parentNode === bar ? x : null);
      hasMenu = true;
      return;
    }
    var walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT), node;
    while ((node = walk.nextNode())) {
      if (node.nodeValue.trim() !== 'Giao diện') continue;
      // Leo lên tới khối chứa cả các mục anh em; con trực tiếp của khối đó là một mục menu
      var item = node.parentElement, list = item.parentElement, found = false;
      for (var up = 0; up < 4 && list && list !== document.body; up++) {
        var all = list.textContent;
        if (all.indexOf('Âm thanh') >= 0 && all.indexOf('Phụ đề') >= 0) { found = true; break; }
        item = list; list = list.parentElement;
      }
      if (!found) continue;
      entry = item.cloneNode(true);
      [entry].concat([].slice.call(entry.querySelectorAll('*'))).forEach(function (n) {
        [].slice.call(n.attributes).forEach(function (a) { if (a.name === 'id' || a.name.indexOf('data-') === 0) n.removeAttribute(a.name); });
      });
      var w = document.createTreeWalker(entry, NodeFilter.SHOW_TEXT), t;
      while ((t = w.nextNode())) if (t.nodeValue.trim() === 'Giao diện') t.nodeValue = 'Tùy chỉnh';
      isolate(entry);
      entry.addEventListener('click', function (e) { e.preventDefault(); if (!panel) open(); });
      list.appendChild(entry);
      hasMenu = true;
      return;
    }
  }

  /* ---------- player chung: thanh điều khiển của app phủ lên player của web ---------- */
  var ui = null, ctl = null, uiT = 0, uiP = {}, dragging = false, hold = null, held = false;
  // Ẩn giao diện của web (thanh điều khiển, nút giữa, menu Cài đặt của JW Player) khi thanh điều khiển của app đang hiện.
  // Chỉ có tác dụng khi <html> có class apk-ps-on; tắt "Player chung của app" thì giao diện web hiện lại như cũ.
  var WEB_SKIN = '.jw-controls,.jw-controlbar,.jw-display,.jw-logo,.jw-title,.jw-settings-menu,.jw-rightclick';
  var skinStyle = null;
  function webSkin(on) {
    if (on && !skinStyle) {
      skinStyle = el('style', null, WEB_SKIN.split(',').map(function (s) { return 'html.apk-ps-on ' + s; }).join(',') + '{display:none!important}');
      (document.head || document.documentElement).appendChild(skinStyle);
    }
    document.documentElement.classList.toggle('apk-ps-on', !!on);
  }
  // Khối player: tổ tiên ngoài cùng có cùng kích thước với video
  function playerBox(v) {
    var box = v, r = v.getBoundingClientRect(), p = v.parentElement;
    while (p && p !== document.body && p !== document.documentElement) {
      var q = p.getBoundingClientRect();
      if (Math.abs(q.width - r.width) > 4 || Math.abs(q.height - r.height) > 4) break;
      box = p; p = p.parentElement;
    }
    return box;
  }
  // Chưa phát, video ngắn (quảng cáo), đang chiếu quảng cáo JW hoặc đang thu nhỏ: để nguyên player của web
  function wantUi() {
    return cfg.unified && video && isFinite(video.duration) && video.duration >= 120 && window.innerWidth >= 280 &&
      !document.querySelector('.jw-flag-ads,[data-apk-mini]');
  }
  function showCtl() {
    if (!ctl) return;
    ctl.style.visibility = 'visible';
    clearTimeout(uiT);
    uiT = setTimeout(function () { if (video && !video.paused && !dragging) ctl.style.visibility = 'hidden'; else showCtl(); }, 3000);
    refreshUi();
  }
  function refreshUi() {
    if (!ui || !video) return;
    uiP.play.textContent = video.paused ? '▶' : '❚❚';
    uiP.mute.textContent = video.muted ? '🔇' : '🔊';
    uiP.time.textContent = mmss(video.currentTime) + ' / ' + mmss(video.duration);
    if (!dragging) uiP.bar.value = Math.round(video.currentTime / video.duration * 1000) || 0;
  }
  function toggleFs() {
    if (fsEl()) { (document.exitFullscreen || document.webkitExitFullscreen).call(document); return; }
    var b = playerBox(video);
    if (b === video && video.parentElement) b = video.parentElement;
    var f = b.requestFullscreen || b.webkitRequestFullscreen;
    if (f) f.call(b);
  }
  function endHoldUi() {
    if (!hold) return;
    clearTimeout(hold.t);
    if (hold.on && video) video.playbackRate = hold.rate;
    hold = null;
  }
  function buildUi() {
    ui = el('div', 'position:fixed;z-index:2147483400;touch-action:pan-y;-webkit-user-select:none;user-select:none;overflow:hidden');
    isolate(ui);
    ui.setAttribute('data-apk-ui', '1');
    ctl = el('div', 'position:absolute;inset:0;background:linear-gradient(transparent 55%,rgba(0,0,0,.75));pointer-events:none');
    var round = function (label, size, fn) {
      var b = btn(label, false, function () { fn(); showCtl(); });
      b.style.cssText += ';pointer-events:auto;border-radius:99px;min-width:' + size + 'px;height:' + size + 'px;padding:0 8px;background:rgba(0,0,0,.55);font-size:' + Math.round(size * 0.36) + 'px';
      return b;
    };
    var mid = el('div', 'position:absolute;left:0;right:0;top:42%;transform:translateY(-50%);display:flex;justify-content:center;align-items:center;gap:36px');
    uiP.play = round('▶', 60, function () { if (video.paused) video.play(); else video.pause(); });
    mid.appendChild(round('−10', 46, function () { seek(-10); }));
    mid.appendChild(uiP.play);
    mid.appendChild(round('+10', 46, function () { seek(10); }));
    var bottom = el('div', 'position:absolute;left:8px;right:8px;bottom:6px;pointer-events:auto');
    uiP.bar = el('input', 'width:100%;margin:0 0 4px;accent-color:#2f8cff;touch-action:none');
    uiP.bar.type = 'range'; uiP.bar.min = 0; uiP.bar.max = 1000;
    uiP.bar.oninput = function () { dragging = true; uiP.time.textContent = mmss(uiP.bar.value / 1000 * video.duration) + ' / ' + mmss(video.duration); };
    uiP.bar.onchange = function () { video.currentTime = uiP.bar.value / 1000 * video.duration; dragging = false; showCtl(); };
    var line = el('div', 'display:flex;align-items:center;gap:6px');
    uiP.mute = round('🔊', 34, function () { video.muted = !video.muted; });
    uiP.time = el('span', 'font:600 12px sans-serif;color:#fff;margin-right:auto;white-space:nowrap');
    line.appendChild(uiP.mute);
    line.appendChild(uiP.time);
    line.appendChild(round('Web', 34, function () { cfg.unified = false; save(); removeUi(); tick(); peek(); }));
    line.appendChild(round('⚙', 34, open));
    line.appendChild(round('⛶', 34, toggleFs));
    bottom.appendChild(uiP.bar); bottom.appendChild(line);
    ctl.appendChild(mid); ctl.appendChild(bottom); ui.appendChild(ctl);

    // Giữ để phát x2 khi xem thường; toàn màn hình đã do lớp native xử lý
    ui.addEventListener('pointerdown', function (e) {
      held = false; endHoldUi();
      if (e.target !== ui && e.target !== ctl) return;
      if (fsEl()) return;
      var h = hold = { x: e.clientX, y: e.clientY, on: false, rate: 1 };
      h.t = setTimeout(function () {
        if (hold !== h || !video || video.paused) return;
        h.on = held = true; h.rate = video.playbackRate; video.playbackRate = 2;
        showHud('▶▶ x2');
      }, 350);
    });
    ui.addEventListener('pointermove', function (e) { if (hold && !hold.on && Math.abs(e.clientX - hold.x) + Math.abs(e.clientY - hold.y) > 14) endHoldUi(); });
    ui.addEventListener('pointerup', endHoldUi);
    ui.addEventListener('pointercancel', endHoldUi);
    ui.addEventListener('contextmenu', function (e) { e.preventDefault(); });
    ui.addEventListener('click', function (e) {
      if (e.target !== ui && e.target !== ctl) return;
      if (held) { held = false; return; }
      if (ctl.style.visibility === 'hidden') showCtl(); else { ctl.style.visibility = 'hidden'; clearTimeout(uiT); }
    });
    showCtl();
  }
  function removeUi() { endHoldUi(); webSkin(false); if (ui) { ui.remove(); ui = ctl = null; dragging = false; clearTimeout(uiT); } }
  function placeUi() {
    if (!ui || !video) return;
    var r = playerBox(video).getBoundingClientRect();
    ui.style.left = r.left + 'px'; ui.style.top = r.top + 'px';
    ui.style.width = r.width + 'px'; ui.style.height = r.height + 'px';
  }
  function syncUi() {
    if (!wantUi()) { removeUi(); return false; }
    if (!ui) buildUi();
    mount(ui); placeUi(); refreshUi(); webSkin(true);
    return true;
  }

  function boot() {
    window.addEventListener('scroll', placeUi, true);
    window.addEventListener('resize', placeUi);
    setInterval(function () { if (ui && ctl.style.visibility !== 'hidden') refreshUi(); }, 300);
    document.addEventListener('click', function () { setTimeout(addEntry, 80); }, true);
    var active = { capture: true, passive: false };
    document.addEventListener('touchstart', swipeStart, active);
    document.addEventListener('touchmove', swipeMove, active);
    document.addEventListener('touchend', swipeEnd, active);
    document.addEventListener('touchcancel', swipeEnd, active);
    ['pointerdown', 'touchstart'].forEach(function (ev) { document.addEventListener(ev, peek, true); });
    document.addEventListener('fullscreenchange', function () { setTimeout(function () { tick(); peek(); }, 100); });
    window.addEventListener('pagehide', function () { native(false); });
    setInterval(tick, 700);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot); else boot();
})();
