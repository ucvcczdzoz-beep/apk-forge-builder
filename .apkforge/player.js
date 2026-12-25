/* Video Player Settings của app: chạy trong mọi khung (kể cả iframe player) */
(function () {
  'use strict';
  if (window.__apkPS) return;
  window.__apkPS = 1;

  var KEY = 'apk_player_settings';
  var DEF = { unified: true, swipe: true, rate: 1, loop: false, resume: true, skipIntro: 0, autoNext: false, skipOutro: 0, keepAwake: false, fit: '', zoom: 100, flip: false, rotate: false, bright: 100, contrast: 100, sat: 100, warm: 0, boost: 100, bass: 0, volume: 100, avSync: 0, subSize: 22, subColor: '#ffffff', subBottom: 8, subEnabled: true, glass: true, neon: true, tabAnim: true, autoHide: true, opacity: 92, orientationLock: false, screenLock: false };
  var cfg = {}, k;
  for (k in DEF) cfg[k] = DEF[k];
  try { var old = JSON.parse(localStorage.getItem(KEY) || '{}'); for (k in DEF) if (typeof old[k] === typeof DEF[k]) cfg[k] = old[k]; } catch (e) {}
  var save = function () { try { localStorage.setItem(KEY, JSON.stringify(cfg)); } catch (e) {} };

  var video = null, gear = null, panel = null, body = null, note = null, tab = 'play', navEl = null, openDrop = '';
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
      v.style.objectFit = cfg.fit === 'original' ? 'contain' : cfg.fit;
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
      if ((cfg.boost === 100 && !cfg.bass && !cfg.avSync) || !canBoost(v)) return;
      try {
        ac = ac || new (window.AudioContext || window.webkitAudioContext)();
        if (ac.state !== 'running') { ac.resume(); if (ac.state !== 'running') { setTimeout(function () { if (ac.state === 'running') applyAudio(v); }, 250); return; } }
        n = { bass: ac.createBiquadFilter(), gain: ac.createGain(), delay: ac.createDelay(1.5) };
        n.bass.type = 'lowshelf'; n.bass.frequency.value = 180;
        var comp = ac.createDynamicsCompressor(); // hạn chế rè khi khuếch đại
        ac.createMediaElementSource(v).connect(n.bass);
        n.bass.connect(n.gain); n.gain.connect(n.delay); n.delay.connect(comp); comp.connect(ac.destination);
        audio.set(v, n);
      } catch (e) { return; }
    }
    n.gain.gain.value = cfg.boost / 100;
    n.bass.gain.value = cfg.bass; n.delay.delayTime.value = Math.max(0, cfg.avSync / 1000);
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
      syncSubtitle();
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
  /* ---------- bảng cài đặt: menu trái 7 mục + danh sách phải (giống Video Player Settings) ---------- */
  var ICON = {
    gear: '<circle cx="12" cy="12" r="3"/><path d="M12 2.5v3M12 18.5v3M2.5 12h3M18.5 12h3M5.3 5.3l2.1 2.1M16.6 16.6l2.1 2.1M5.3 18.7l2.1-2.1M16.6 7.4l2.1-2.1"/>',
    play: '<circle cx="12" cy="12" r="9"/><path d="M10 8.5v7l5.5-3.5z" fill="currentColor"/>',
    video: '<rect x="3" y="4" width="18" height="12" rx="2"/><path d="M8 20h8M12 16v4"/>',
    audio: '<path d="M4 15v-3a8 8 0 0 1 16 0v3"/><rect x="3" y="14" width="4" height="6" rx="1"/><rect x="17" y="14" width="4" height="6" rx="1"/>',
    sub: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M7 11h4M13 11h4M7 15h7"/>',
    ui: '<circle cx="12" cy="12" r="9"/><circle cx="8" cy="10" r="1.3" fill="currentColor"/><circle cx="12" cy="7.5" r="1.3" fill="currentColor"/><circle cx="16" cy="10" r="1.3" fill="currentColor"/>',
    keys: '<rect x="2" y="6" width="20" height="12" rx="2"/><path d="M6 10h.01M10 10h.01M14 10h.01M18 10h.01M7 14h10"/>',
    custom: '<path d="M4 7h10M18 7h2M4 17h2M10 17h10"/><circle cx="16" cy="7" r="2"/><circle cx="8" cy="17" r="2"/>',
    chev: '<path d="M6 9l6 6 6-6"/>'
  };
  var TABS = [['play', 'Phát', 'play'], ['video', 'Video', 'video'], ['audio', 'Âm thanh', 'audio'], ['sub', 'Phụ đề', 'sub'], ['ui', 'Giao diện', 'ui'], ['keys', 'Phím tắt', 'keys'], ['custom', 'Tùy chỉnh', 'custom']];
  function svg(name, size) {
    var s = el('span', 'display:inline-flex;flex:none;color:inherit');
    s.innerHTML = '<svg xmlns="http://www.w3.org/2000/svg" width="' + size + '" height="' + size + '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">' + ICON[name] + '</svg>';
    return s;
  }
  function mmss(t) { var m = Math.floor(t / 60), s = Math.floor(t % 60); return m + ':' + (s < 10 ? '0' : '') + s; }
  function seek(d) { if (video && isFinite(video.duration)) video.currentTime = Math.max(0, Math.min(video.duration, video.currentTime + d)); }

  // Một dòng: tên ở trái, điều khiển ở phải; phần extra (nếu có) nằm dưới
  function rowBase(label, ctl, extra) {
    var w = el('div', 'padding:12px 14px;border-bottom:1px solid rgba(255,255,255,.08)');
    var h = el('div', 'display:flex;align-items:center;gap:12px;min-height:34px');
    h.appendChild(el('span', 'flex:1;min-width:0;font:500 15px sans-serif;color:#e8edf7', label));
    if (ctl) h.appendChild(ctl);
    w.appendChild(h);
    if (extra) w.appendChild(extra);
    body.appendChild(w);
  }
  function toggleRow(title, on, fn) {
    var t = el('button', 'position:relative;flex:none;width:46px;height:26px;margin:0;padding:0;border:0;border-radius:99px;cursor:pointer;touch-action:manipulation;background:' + (on ? '#2f8cff' : 'rgba(255,255,255,.22)'));
    t.type = 'button';
    t.setAttribute('role', 'switch'); t.setAttribute('aria-checked', on ? 'true' : 'false');
    t.appendChild(el('i', 'position:absolute;top:3px;left:' + (on ? '23px' : '3px') + ';width:20px;height:20px;border-radius:50%;background:#fff;box-shadow:0 1px 3px rgba(0,0,0,.4);transition:left .15s'));
    t.onclick = function () { fn(!on); draw(); };
    rowBase(title, t);
  }
  // Mục có danh sách lựa chọn: bấm để mở, chọn xong thì đóng
  function dropRow(title, cur, list, fn, note) {
    var cname = '';
    list.forEach(function (o) { if (o[0] === cur) cname = o[1]; });
    var opened = openDrop === title;
    var b = el('button', 'display:inline-flex;align-items:center;gap:2px;margin:0;padding:6px 2px 6px 10px;border:0;background:none;color:#fff;font:700 14px sans-serif;white-space:nowrap;cursor:pointer;touch-action:manipulation', cname || '—');
    b.type = 'button';
    b.appendChild(svg('chev', 18));
    b.onclick = function () { openDrop = opened ? '' : title; draw(); };
    var extra = null;
    if (opened) {
      extra = el('div', 'display:flex;flex-wrap:wrap;gap:6px;padding-top:10px');
      list.forEach(function (o) { extra.appendChild(btn(o[1], o[0] === cur, function () { openDrop = ''; fn(o[0]); draw(); })); });
    }
    rowBase(note ? title + ' · ' + note : title, b, extra);
  }
  function sliderRow(title, key, min, max, step, unit, after) {
    var out = el('span', 'font:700 14px sans-serif;color:#fff;white-space:nowrap', cfg[key] + unit);
    var r = el('input', 'display:block;width:100%;margin:8px 0 0;accent-color:#2f8cff;touch-action:none');
    r.type = 'range'; r.min = min; r.max = max; r.step = step; r.value = cfg[key];
    r.oninput = function () { cfg[key] = Number(r.value); out.textContent = cfg[key] + unit; save(); after(video); };
    rowBase(title, out, r);
  }
  function chipRow(title, items) {
    var box = el('div', 'display:flex;flex-wrap:wrap;gap:6px;padding-top:10px');
    items.forEach(function (o) { box.appendChild(btn(o[0], !!o[2], o[1])); });
    rowBase(title, null, box);
  }
  function infoRow(title, text) { rowBase(title, el('span', 'font:600 13px sans-serif;color:#9aa3b8;text-align:right', text)); }
  function qualityRow() {
    var jw = null, levels = [];
    try { jw = window.jwplayer && window.jwplayer(); levels = (jw && jw.getQualityLevels && jw.getQualityLevels()) || []; } catch (e) {}
    if (levels.length > 1) dropRow('Chất lượng', jw.getCurrentQuality(), levels.map(function (q, i) { return [i, q.label || String(i + 1)]; }), function (i) { jw.setCurrentQuality(i); });
    else infoRow('Chất lượng', 'Theo nguồn video');
  }
  function resetAll() {
    for (var x in DEF) cfg[x] = DEF[x];
    ab.a = ab.b = null; sleepAt = 0; sleepMin = 0; save();
    if (video) { video.playbackRate = 1; apply(video); applyAudio(video); }
    draw();
  }


  var subTrack = [], subNode = null, subOffset = 0;
  function parseSubs(raw) {
    var clean = String(raw || '').replace(/\r/g,'').replace(/^\uFEFF/,'');
    var blocks = clean.split(/\n\s*\n/), out = [];
    blocks.forEach(function (b) {
      var lines = b.split('\n'), ix = lines.findIndex(function(x){return /-->/.test(x);});
      if (ix < 0) return;
      var m = lines[ix].match(/(\d{1,2}:\d{2}:\d{2}[,.]\d{1,3}|\d{1,2}:\d{2}[,.]\d{1,3})\s*-->\s*(\d{1,2}:\d{2}:\d{2}[,.]\d{1,3}|\d{1,2}:\d{2}[,.]\d{1,3})/);
      if (!m) return;
      function sec(t){var p=t.replace(',','.').split(':');return p.length===3?(+p[0])*3600+(+p[1])*60+parseFloat(p[2]):(+p[0])*60+parseFloat(p[1]);}
      var text=lines.slice(ix+1).join('\n').replace(/<[^>]*>/g,'').trim();
      if(text) out.push({a:sec(m[1]),b:sec(m[2]),t:text});
    });
    return out.sort(function(a,b){return a.a-b.a;});
  }
  function subtitleNode() {
    if (!subNode) { subNode=el('div','position:fixed;left:5%;right:5%;bottom:8%;z-index:2147483590;text-align:center;pointer-events:none;font:700 22px/1.35 sans-serif;color:#fff;text-shadow:0 2px 5px #000,0 0 9px #000;white-space:pre-line'); subNode.style.webkitTextStroke='0.35px #111'; }
    mount(subNode); subNode.style.fontSize=cfg.subSize+'px'; subNode.style.color=cfg.subColor; subNode.style.bottom=cfg.subBottom+'%';
    return subNode;
  }
  function syncSubtitle() {
    if (!video || !subTrack.length || !cfg.subEnabled) { if(subNode) subNode.textContent=''; return; }
    var t=video.currentTime-subOffset, hit=null;
    for(var i=0;i<subTrack.length;i++){if(t>=subTrack[i].a && t<=subTrack[i].b){hit=subTrack[i];break;}}
    subtitleNode().textContent=hit?hit.t:'';
  }
  function loadSubtitle(file) {
    var reader=new FileReader();
    reader.onload=function(){subTrack=parseSubs(reader.result); if(!subTrack.length){toastSub('Không đọc được định dạng SRT');return;} cfg.subEnabled=true;save();syncSubtitle();if(panel)draw();};
    reader.readAsText(file,'UTF-8');
  }
  function toastSub(msg){ if(note)note.textContent=msg; else console.log(msg); }
  function requestFullscreen() {
    var target=video && (video.parentElement || video);
    try { var p=(target.requestFullscreen||target.webkitRequestFullscreen).call(target); if(p&&p.catch)p.catch(function(){video.requestFullscreen&&video.requestFullscreen();}); }
    catch(e){try{video.requestFullscreen();}catch(x){}}
  }
  function enterPip(){try{if(window.ApkNative&&ApkNative.enterPip){ApkNative.enterPip();return;}if(video&&video.requestPictureInPicture)video.requestPictureInPicture();}catch(e){}}
  function lockOrientation(on){try{if(on&&screen.orientation&&screen.orientation.lock)screen.orientation.lock('landscape').catch(function(){});else if(screen.orientation&&screen.orientation.unlock)screen.orientation.unlock();}catch(e){}}

  function skinPanel(){if(!panel)return;panel.style.background=cfg.glass?'rgba(9,15,30,'+(cfg.opacity/100)+')':'#101827';panel.style.backdropFilter=cfg.glass?'blur(26px) saturate(180%)':'none';panel.style.webkitBackdropFilter=panel.style.backdropFilter;panel.style.borderColor=cfg.neon?'rgba(34,211,238,.9)':'rgba(255,255,255,.14)';panel.style.boxShadow=cfg.neon?'0 0 0 1px rgba(34,211,238,.24),0 0 28px rgba(34,211,238,.28),0 24px 70px rgba(0,0,0,.65)':'0 18px 50px rgba(0,0,0,.6)';}
  function draw() {
    if (!panel) return;
    var top = body.scrollTop;
    body.textContent = '';
    Array.prototype.forEach.call(navEl.querySelectorAll('[data-tab]'), function (b) {
      var on = b.getAttribute('data-tab') === tab;
      b.style.background = on ? 'rgba(47,140,255,.16)' : 'transparent';
      b.style.borderColor = on ? '#2f8cff' : 'transparent';
      b.style.color = on ? '#fff' : '#9aa3b8';
    });
    if (tab === 'play') {
      qualityRow();
      dropRow('Tốc độ', cfg.rate, [0.5, 0.75, 1, 1.25, 1.5, 1.75, 2, 2.5, 3].map(function (x) { return [x, x === 1 ? 'Chuẩn' : x + 'x']; }), setRate);
      toggleRow('Lặp lại video', cfg.loop, function (x) { cfg.loop = x; save(); });
      toggleRow('Tự chuyển tập sau khi hết phim', cfg.autoNext, function (x) { cfg.autoNext = x; save(); });
      chipRow('Tua nhanh', [['−30s', function () { seek(-30); }], ['−5s', function () { seek(-5); }], ['+5s', function () { seek(5); }], ['+30s', function () { seek(30); }], ['Qua OP +85s', function () { seek(85); }]]);
      chipRow('Lặp đoạn A–B', [
        [ab.a === null ? 'Đặt A' : 'A ' + mmss(ab.a), function () { if (video) { ab.a = video.currentTime; ab.b = null; draw(); } }, ab.a !== null],
        [ab.b === null ? 'Đặt B' : 'B ' + mmss(ab.b), function () { if (video && ab.a !== null && video.currentTime > ab.a + 1) { ab.b = video.currentTime; draw(); } }, ab.b !== null],
        ['Xóa', function () { ab.a = ab.b = null; draw(); }, false]
      ]);
      dropRow('Tự bỏ qua đoạn đầu', cfg.skipIntro, [[0, 'Tắt'], [30, '30s'], [60, '60s'], [85, '85s'], [90, '90s']], function (x) { cfg.skipIntro = x; save(); });
      dropRow('Bỏ qua ED (sang tập sau khi còn lại)', cfg.skipOutro, [[0, 'Tắt'], [60, '60s'], [90, '90s'], [120, '120s']], function (x) { cfg.skipOutro = x; save(); });
      dropRow('Hẹn giờ tạm dừng', sleepMin, [[0, 'Tắt'], [15, '15p'], [30, '30p'], [45, '45p'], [60, '60p']], function (x) { sleepMin = x; sleepAt = x ? Date.now() + x * 60000 : 0; }, sleepAt ? 'còn ' + Math.max(1, Math.ceil((sleepAt - Date.now()) / 60000)) + ' phút' : '');
    } else if (tab === 'video') {
      dropRow('Tỷ lệ khung hình', cfg.fit, [['', 'Fit tự động'], ['contain', 'Fit'], ['cover', 'Fill'], ['original', 'Original']], function (x) { cfg.fit = x; save(); apply(video); });
      chipRow('Màn hình', [['Toàn màn hình', requestFullscreen], ['PiP', enterPip]]);
      toggleRow('Khóa xoay ngang', cfg.orientationLock, function(x){cfg.orientationLock=x;save();lockOrientation(x);});
      toggleRow('Khóa màn hình khi xem', cfg.screenLock, function(x){cfg.screenLock=x;cfg.keepAwake=x;save();keepAwake();});
      sliderRow('Phóng to', 'zoom', 100, 200, 5, '%', apply);
      sliderRow('Độ sáng', 'bright', 50, 150, 5, '%', apply);
      sliderRow('Tương phản', 'contrast', 50, 150, 5, '%', apply);
      sliderRow('Độ bão hòa', 'sat', 0, 200, 5, '%', apply);
      sliderRow('Lọc ánh sáng xanh', 'warm', 0, 60, 5, '%', apply);
      toggleRow('Lật ngang', cfg.flip, function (x) { cfg.flip = x; save(); apply(video); });
      toggleRow('Xoay 180°', cfg.rotate, function (x) { cfg.rotate = x; save(); apply(video); });
    } else if (tab === 'audio') {
      toggleRow('Tắt tiếng', !!(video && video.muted), function (x) { if (video) video.muted = x; });
      sliderRow('Âm lượng trình phát', 'volume', 0, 100, 5, '%', function(){if(video){video.volume=cfg.volume/100;video.muted=cfg.volume===0;}});
      sliderRow('Đồng bộ âm thanh với hình ảnh', 'avSync', 0, 500, 10, ' ms', function(){applyAudio(video);});
      if (video && (audio.get(video) || canBoost(video))) {
        sliderRow('Tăng âm lượng', 'boost', 100, 300, 10, '%', applyAudio);
        sliderRow('Tăng âm trầm', 'bass', 0, 15, 1, ' dB', applyAudio);
      } else {
        infoRow('Tăng âm lượng', 'Nguồn này không hỗ trợ');
      }
    } else if (tab === 'sub') {
      var pick=el('input','display:block;width:100%;margin:8px 0;color:#fff;font:13px sans-serif');pick.type='file';pick.accept='.srt,text/plain';pick.onchange=function(){if(pick.files&&pick.files[0])loadSubtitle(pick.files[0]);};
      rowBase('Chọn file phụ đề SRT',null,pick);
      toggleRow('Hiển thị phụ đề',cfg.subEnabled,function(x){cfg.subEnabled=x;save();syncSubtitle();});
      sliderRow('Kích thước chữ','subSize',14,36,1,' px',function(){syncSubtitle();});
      var colors=el('div','display:flex;gap:10px;align-items:center;padding-top:8px'), color=el('input','width:48px;height:38px;border:0;background:transparent');color.type='color';color.value=cfg.subColor;color.oninput=function(){cfg.subColor=color.value;save();syncSubtitle();};colors.appendChild(color);rowBase('Màu chữ',null,colors);
      sliderRow('Vị trí phụ đề','subBottom',2,24,1,'%',function(){syncSubtitle();});
      sliderRow('Đồng bộ thời gian','avSync',-500,500,50,' ms',function(){subOffset=cfg.avSync/1000;syncSubtitle();});
    } else if (tab === 'ui') {
      toggleRow('Player chung của app', cfg.unified, function (x) { cfg.unified = x; save(); setTimeout(tick, 0); });
      toggleRow('Giao diện kính mờ',cfg.glass,function(x){cfg.glass=x;save();skinPanel();});
      toggleRow('Viền xanh neon',cfg.neon,function(x){cfg.neon=x;save();skinPanel();});
      toggleRow('Hiệu ứng chuyển tab',cfg.tabAnim,function(x){cfg.tabAnim=x;save();});
      toggleRow('Tự ẩn thanh điều khiển',cfg.autoHide,function(x){cfg.autoHide=x;save();});
      sliderRow('Độ trong suốt','opacity',35,100,5,'%',function(){skinPanel();});
      toggleRow('Giữ màn hình sáng khi đang phát', cfg.keepAwake, function (x) { cfg.keepAwake = x; save(); });
    } else if (tab === 'keys') {
      infoRow('Chạm đúp bên trái / phải', 'Tua −10s / +10s');
      infoRow('Giữ video (player chung)', 'Tốc độ x2');
      toggleRow('Vuốt chỉnh độ sáng / âm lượng khi toàn màn hình', cfg.swipe, function (x) { cfg.swipe = x; save(); });
    } else {
      toggleRow('Nhớ vị trí đang xem', cfg.resume, function (x) { cfg.resume = x; save(); });
      rowBase('Đặt lại tất cả về mặc định', btn('↺ Đặt lại', false, resetAll));
    }
    body.scrollTop = top;
  }

  function isolate(node) {
    node.setAttribute('data-apk-ps', '1');
    ['click', 'dblclick', 'pointerdown', 'pointerup', 'mousedown', 'mouseup', 'touchstart', 'touchend', 'keydown'].forEach(function (ev) {
      node.addEventListener(ev, function (e) { e.stopPropagation(); });
    });
  }
  function close() { if (panel) { panel.remove(); panel = body = navEl = null; openDrop = ''; native(false); peek(); } }
  function open() {
    if (panel) return close();
    panel = el('div', 'position:fixed;left:50%;top:50%;transform:translate(-50%,-50%);width:min(760px,calc(100% - 20px));height:min(540px,calc(100% - 28px));box-sizing:border-box;z-index:2147483600;display:flex;flex-direction:column;background:#121624;border:1px solid rgba(47,140,255,.7);border-radius:18px;box-shadow:0 18px 50px rgba(0,0,0,.6);text-align:left;color:#fff;overflow:hidden');
    isolate(panel);
    var head = el('div', 'display:flex;align-items:center;gap:10px;padding:14px 16px;border-bottom:1px solid rgba(255,255,255,.1)');
    var gi = el('span', 'display:inline-flex;color:#2f8cff');
    gi.appendChild(svg('gear', 24));
    var x = el('button', 'border:0;background:none;color:#fff;font:400 24px sans-serif;line-height:1;padding:2px 6px;cursor:pointer;touch-action:manipulation', '✕');
    x.type = 'button'; x.onclick = close;
    head.appendChild(gi);
    head.appendChild(el('b', 'flex:1;font:700 19px sans-serif;color:#fff', 'Cài đặt'));
    head.appendChild(x);
    var main = el('div', 'flex:1;min-height:0;display:flex');
    navEl = el('div', 'flex:0 0 auto;width:36%;min-width:112px;max-width:200px;box-sizing:border-box;display:flex;flex-direction:column;gap:6px;padding:10px 8px;border-right:1px solid rgba(255,255,255,.1);overflow-y:auto;overscroll-behavior:contain');
    TABS.forEach(function (t) {
      var b = el('button', 'display:flex;align-items:center;gap:10px;width:100%;margin:0;padding:10px;border:1.5px solid transparent;border-radius:14px;background:transparent;color:#9aa3b8;font:600 14px sans-serif;text-align:left;cursor:pointer;touch-action:manipulation');
      b.type = 'button'; b.setAttribute('data-tab', t[0]);
      b.appendChild(svg(t[2], 22));
      b.appendChild(el('span', 'min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap', t[1]));
      b.onclick = function () { tab = t[0]; openDrop = ''; body.scrollTop = 0; if(cfg.tabAnim){body.style.opacity='0';body.style.transform='translateY(7px)';setTimeout(function(){draw();body.style.transition='opacity .22s ease,transform .22s ease';body.style.opacity='1';body.style.transform='none';},45);}else draw(); };
      navEl.appendChild(b);
    });
    body = el('div', 'flex:1;min-width:0;min-height:0;overflow-y:auto;overscroll-behavior:contain');
    main.appendChild(navEl); main.appendChild(body);
    panel.appendChild(head); panel.appendChild(main);
    mount(panel); native(true); skinPanel(); draw();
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
    hideT = setTimeout(function () { gear.style.opacity = '0'; gear.style.pointerEvents = 'none'; }, cfg.autoHide ? 2600 : 999999);
  }
  function tick() {
    var v = findVideo();
    if (v !== video) { video = v; hasMenu = false; entry && entry.remove(); entry = null; ab.a = ab.b = null; if (v) { hook(v); apply(v); v.volume=cfg.volume/100; applyRate(v); if (!v.paused) applyAudio(v); } if (panel) draw(); }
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
    // Cho phép vuốt tua trực tiếp trên video ở cả chế độ toàn màn hình lẫn player phủ của APK.
    if (!cfg.swipe || !video || panel || (!fsEl() && !ui) || e.touches.length !== 1) return;
    if (e.target && e.target.closest && e.target.closest('[data-apk-ps],button,a,input,select,textarea,[role="button"],[role="slider"],.vjs-control-bar,.jw-controlbar,.plyr__controls')) return;
    var t = e.touches[0], rect = ui ? ui.getBoundingClientRect() : {top:0,bottom:window.innerHeight,left:0,right:window.innerWidth};
    if (t.clientY < Math.max(rect.top, window.innerHeight * 0.08) || t.clientY > Math.min(rect.bottom, window.innerHeight * 0.88)) return;
    sw = { x:t.clientX, y:t.clientY, startX:t.clientX, startY:t.clientY,
      bright:t.clientX < (rect.left + rect.right) / 2, on:false, mode:'', from:0,
      startTime:video.currentTime || 0, duration:isFinite(video.duration) ? video.duration : 0, target:video.currentTime || 0 };
  }
  function swipeMove(e) {
    if (!sw) return;
    if (e.touches.length !== 1) { sw = null; return; }
    var t=e.touches[0], dx=t.clientX-sw.startX, dy=t.clientY-sw.startY;
    if (!sw.on) {
      if (Math.abs(dx)<12 && Math.abs(dy)<12) return;
      if (Math.abs(dx)>Math.abs(dy)*1.15 && sw.duration>0) {
        sw.on=true; sw.mode='seek';
      } else if (Math.abs(dy)>Math.abs(dx)*1.15) {
        sw.on=true; sw.mode='level'; sw.from=readLevel(sw.bright);
      } else return;
    }
    if (e.cancelable) e.preventDefault();
    e.stopPropagation();
    if (sw.mode==='seek') {
      // Một chiều rộng màn hình tương ứng khoảng 1/3 thời lượng, cho phép tinh chỉnh mượt.
      sw.target=Math.max(0,Math.min(sw.duration,sw.startTime + dx * sw.duration / Math.max(1,window.innerWidth*3)));
      if (uiP.bar) { uiP.bar.value=Math.round(sw.target/sw.duration*1000); }
      if (uiP.time) uiP.time.textContent=mmss(sw.target)+' / '+mmss(sw.duration);
      showHud('◀  '+mmss(sw.target)+' / '+mmss(sw.duration)+'  ▶');
    } else {
      var x=clamp(sw.from-dy/(window.innerHeight*0.7));
      writeLevel(sw.bright,x);
      showHud((sw.bright?'☀ Độ sáng ':'🔊 Âm lượng ')+Math.round(x*100)+'%');
    }
  }
  function swipeEnd(e) {
    if (sw && sw.on) {
      if (e.cancelable) e.preventDefault();
      e.stopPropagation();
      if (sw.mode==='seek' && video && isFinite(video.duration)) {
        video.currentTime=Math.max(0,Math.min(video.duration,sw.target));
        showHud('▶ '+mmss(video.currentTime));
        refreshUi(); showCtl();
      } else if (sw.mode==='level' && sw.bright) save();
    }
    sw=null;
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
