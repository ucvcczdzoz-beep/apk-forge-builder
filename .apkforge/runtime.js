(function () {
  'use strict';
  var C = window.__APK_CFG || {}, S = C.splash || {}, SEC = C.security || {};
  var ss = function (k, v) { try { if (v === undefined) return sessionStorage.getItem(k); sessionStorage.setItem(k, v); } catch (e) {} return null; };
  var ls = function (k, v) { try { if (v === undefined) return localStorage.getItem(k); localStorage.setItem(k, v); } catch (e) {} return null; };
  var dark = !!(window.matchMedia && matchMedia('(prefers-color-scheme: dark)').matches);

  function addStyle(css) { var s = document.createElement('style'); s.textContent = css; (document.head || document.documentElement).appendChild(s); }
  function mk(tag, css, html) { var e = document.createElement(tag); if (css) e.style.cssText = css; if (html) e.innerHTML = html; return e; }

  function guards() {
  if (SEC.crash) {
    var logErr = function (m) { try { var a = JSON.parse(ls('__apk_errors') || '[]'); a.push({ t: Date.now(), m: String(m).slice(0, 400) }); ls('__apk_errors', JSON.stringify(a.slice(-50))); } catch (e) {} };
    window.addEventListener('error', function (e) { logErr(e.message + ' @' + e.filename + ':' + e.lineno); });
    window.addEventListener('unhandledrejection', function (e) { logErr('Promise: ' + (e.reason && e.reason.message || e.reason)); });
  }
  if (SEC.anticopy) {
    addStyle('*{-webkit-user-select:none;user-select:none;-webkit-touch-callout:none}input,textarea,[contenteditable="true"]{-webkit-user-select:text;user-select:text}');
    var okTarget = function (t) { return t && t.closest && t.closest('input,textarea,[contenteditable="true"]'); };
    ['contextmenu', 'copy', 'cut', 'selectstart', 'dragstart'].forEach(function (ev) {
      document.addEventListener(ev, function (e) { if (!okTarget(e.target)) e.preventDefault(); }, true);
    });
  }
  }
  guards();

  function decryptHtml(E) {
    var b = function (s) { var r = atob(s), u = new Uint8Array(r.length); for (var i = 0; i < r.length; i++) u[i] = r.charCodeAt(i); return u; };
    return crypto.subtle.importKey('raw', b(E.k), 'AES-GCM', false, ['decrypt']).then(function (key) {
      return crypto.subtle.decrypt({ name: 'AES-GCM', iv: b(E.iv) }, key, b(E.ct));
    }).then(function (buf) { return new TextDecoder().decode(buf); });
  }

  function splash() {
    return new Promise(function (resolve) {
      if (!S.on || (!C.target && ss('__apk_splash'))) { resolve(); return; }
      ss('__apk_splash', '1');
      var bg = dark ? (S.dark || S.light) : S.light;
      var ov = mk('div', 'position:fixed;inset:0;z-index:2147483647;display:flex;flex-direction:column;justify-content:center;background:' + (bg || '#111') + ';color:' + (S.textColor || '#fff') +
        ';font-family:sans-serif;opacity:1;transition:opacity .45s ease');
      if (S.type === 'image' && S.image) { ov.style.background = (bg || '#111') + ' url(' + S.image + ') center/cover no-repeat'; }
      var done = false;
      function finish() {
        if (done) return; done = true;
        if (S.fade) { ov.style.opacity = '0'; setTimeout(function () { ov.remove(); resolve(); }, 460); } else { ov.remove(); resolve(); }
      }
      if (S.type === 'video' && S.video) {
        var v = mk('video', 'position:absolute;inset:0;width:100%;height:100%;object-fit:cover');
        v.src = S.video; v.muted = true; v.autoplay = true; v.playsInline = true; v.setAttribute('playsinline', '');
        v.addEventListener('ended', finish); v.addEventListener('error', finish);
        ov.appendChild(v);
        var p = v.play && v.play(); if (p && p.catch) p.catch(finish);
        setTimeout(finish, 20000);
        if (S.skippable) {
          var sk = mk('button', 'position:absolute;right:18px;top:calc(env(safe-area-inset-top,0px) + 18px);background:rgba(0,0,0,.55);color:#fff;border:0;border-radius:99px;padding:10px 18px;font-size:15px', 'Bỏ qua');
          sk.onclick = finish; ov.appendChild(sk);
        }
      } else {
        var al = { left: 'left', right: 'right', center: 'center' }[S.pos] || 'center';
        var L = S.loader || 'spinner-text', lo = mk('div', 'position:absolute;left:0;right:0;bottom:calc(env(safe-area-inset-bottom,0px) + 56px);display:flex;flex-direction:column;align-items:center;gap:12px;font-size:15px;opacity:.9');
        addStyle('@keyframes apkspin{to{transform:rotate(360deg)}}@keyframes apkdot{0%,80%,100%{transform:scale(.4);opacity:.4}40%{transform:scale(1);opacity:1}}@keyframes apkbar{0%{left:-40%}100%{left:100%}}');
        var spin = '<div style="width:34px;height:34px;border:4px solid currentColor;border-top-color:transparent;border-radius:50%;animation:apkspin .8s linear infinite;opacity:.9"></div>';
        if (L === 'spinner-text') lo.innerHTML = spin + '<div>Đang tải…</div>';
        else if (L === 'spinner') lo.innerHTML = spin;
        else if (L === 'dots') lo.innerHTML = '<div style="display:flex;gap:8px">' + [0, 1, 2].map(function (i) { return '<i style="width:11px;height:11px;border-radius:50%;background:currentColor;animation:apkdot 1.2s ' + (i * .16) + 's infinite ease-in-out"></i>'; }).join('') + '</div>';
        else if (L === 'bar') lo.innerHTML = '<div style="position:relative;width:180px;height:5px;border-radius:9px;background:rgba(255,255,255,.25);overflow:hidden"><i style="position:absolute;top:0;bottom:0;width:40%;border-radius:9px;background:currentColor;animation:apkbar 1.1s infinite linear"></i></div>';
        ov.appendChild(lo);
        var minWait = new Promise(function (r) { setTimeout(r, 1400); });
        var loaded = new Promise(function (r) { if (document.readyState === 'complete') r(); else window.addEventListener('load', r); setTimeout(r, 4500); });
        Promise.all([minWait, loaded]).then(finish);
      }
      document.documentElement.appendChild(ov);
    });
  }

  function pinGate() {
    return new Promise(function (resolve) {
      if (!SEC.pin || ss('__apk_unlocked')) { resolve(); return; }
      var saved = ls('__apk_pin'), stage = saved ? 'enter' : 'create', first = '', buf = '';
      var enc = function (p) { return btoa('apkforge:' + p); };
      var ov = mk('div', 'position:fixed;inset:0;z-index:2147483646;background:#0d0e14;color:#fff;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:22px;font-family:sans-serif;padding:24px');
      var title = mk('div', 'font-size:22px;font-weight:700'), sub = mk('div', 'font-size:14px;opacity:.7;min-height:20px;text-align:center');
      var dots = mk('div', 'display:flex;gap:16px'), pad = mk('div', 'display:grid;grid-template-columns:repeat(3,74px);gap:14px;margin-top:6px');
      function paint() {
        title.textContent = stage === 'create' ? 'Tạo mã PIN 4 số' : stage === 'confirm' ? 'Nhập lại mã PIN' : 'Nhập mã PIN';
        dots.innerHTML = [0, 1, 2, 3].map(function (i) { return '<i style="width:16px;height:16px;border-radius:50%;border:2px solid #7b7ff7;background:' + (i < buf.length ? '#7b7ff7' : 'transparent') + '"></i>'; }).join('');
      }
      function press(k) {
        if (k === 'del') { buf = buf.slice(0, -1); paint(); return; }
        if (buf.length >= 4) return; buf += k; paint();
        if (buf.length < 4) return;
        setTimeout(function () {
          if (stage === 'create') { first = buf; buf = ''; stage = 'confirm'; sub.textContent = ''; }
          else if (stage === 'confirm') {
            if (buf === first) { ls('__apk_pin', enc(buf)); ss('__apk_unlocked', '1'); ov.remove(); resolve(); return; }
            buf = ''; stage = 'create'; sub.textContent = 'Hai lần nhập không khớp, thử lại.';
          } else {
            if (enc(buf) === saved) { ss('__apk_unlocked', '1'); ov.remove(); resolve(); return; }
            buf = ''; sub.textContent = 'Sai mã PIN.';
          }
          paint();
        }, 120);
      }
      ['1', '2', '3', '4', '5', '6', '7', '8', '9', '', '0', 'del'].forEach(function (k) {
        var b = mk('button', 'height:74px;border-radius:50%;border:0;background:' + (k ? '#1c2036' : 'transparent') + ';color:#fff;font-size:26px', k === 'del' ? '⌫' : k);
        if (k) b.onclick = function () { press(k); }; pad.appendChild(b);
      });
      ov.appendChild(title); ov.appendChild(dots); ov.appendChild(sub); ov.appendChild(pad);
      paint(); document.documentElement.appendChild(ov);
    });
  }

  function permGuide() {
    if (!window.ApkNative) return;
    try { if (localStorage.getItem('apk_perm_skip') === '1') return; } catch (e) {}
    var PL = { CAMERA: 'Camera', RECORD_AUDIO: 'Micro', ACCESS_FINE_LOCATION: 'Vị trí', ACCESS_COARSE_LOCATION: 'Vị trí', POST_NOTIFICATIONS: 'Thông báo', READ_MEDIA_IMAGES: 'Ảnh', READ_MEDIA_VIDEO: 'Video', READ_MEDIA_AUDIO: 'Âm thanh', READ_EXTERNAL_STORAGE: 'Bộ nhớ', CALL_PHONE: 'Gọi điện', READ_PHONE_STATE: 'Điện thoại', READ_CONTACTS: 'Danh bạ', WRITE_CONTACTS: 'Danh bạ', READ_SMS: 'SMS', SEND_SMS: 'SMS', RECEIVE_SMS: 'SMS', READ_CALL_LOG: 'Nhật ký cuộc gọi', READ_CALENDAR: 'Lịch', WRITE_CALENDAR: 'Lịch' };
    var st = function () { try { return JSON.parse(ApkNative.status()); } catch (e) { return null; } };
    var ok = function (s) { return !!s && s.notif && s.battery && s.bgLoc && s.exact && s.missing.length === 0; };
    var s0 = st(); if (!s0 || ok(s0)) return;
    var box = mk('div', 'position:fixed;left:12px;right:12px;bottom:calc(env(safe-area-inset-bottom,0px) + 12px);z-index:2147483600;background:#1b1d2a;color:#fff;border-radius:20px;padding:18px;font-family:sans-serif;box-shadow:0 14px 40px rgba(0,0,0,.5);max-height:70vh;overflow:auto');
    var btn = function (label, fn, primary) {
      var b = mk('button', 'border:0;border-radius:14px;padding:11px 14px;font-size:14px;color:#fff;background:' + (primary ? '#7c5cff' : 'rgba(255,255,255,.14)'), label);
      b.onclick = fn; return b;
    };
    var paint = function (s) {
      var seen = {}, names = [];
      s.missing.forEach(function (m) { var n = PL[m] || m; if (!seen[n]) { seen[n] = 1; names.push(n); } });
      var lines = [];
      if (names.length) lines.push('• Quyền còn thiếu: ' + names.join(', '));
      if (!s.notif) lines.push('• Thông báo: chưa bật');
      if (!s.battery) lines.push('• Chạy nền: chưa cho phép');
      if (!s.bgLoc) lines.push('• Vị trí khi chạy nền: chọn "Luôn cho phép"');
      if (!s.exact) lines.push('• Báo thức chính xác: chưa cho phép');
      box.innerHTML = '';
      box.appendChild(mk('div', 'font-size:17px;font-weight:700;margin-bottom:8px', 'Cấp quyền để ứng dụng chạy đúng'));
      box.appendChild(mk('div', 'font-size:14px;line-height:1.6;opacity:.9;margin-bottom:12px', lines.join('<br>')));
      var row = mk('div', 'display:flex;flex-wrap:wrap;gap:8px');
      if (!ok(s)) row.appendChild(btn('Cấp tất cả quyền', function () { ApkNative.askPermissions(); setTimeout(check, 2000); }, true));
      row.appendChild(btn('Mở cài đặt ứng dụng', function () { ApkNative.openAppSettings(); setTimeout(check, 2000); }));
      if (!s.battery) row.appendChild(btn('Cho phép chạy nền', function () { ApkNative.askBattery(); setTimeout(check, 2000); }));
      if (!s.exact) row.appendChild(btn('Báo thức chính xác', function () { ApkNative.openExactAlarm(); setTimeout(check, 2000); }));
      if (s.auto) row.appendChild(btn('Tự khởi chạy', function () { ApkNative.openAutostart(); }));
      row.appendChild(btn('Để sau', function () { box.remove(); }));
      row.appendChild(btn('Không hiện nữa', function () { try { localStorage.setItem('apk_perm_skip', '1'); } catch (e) {} box.remove(); }));
      box.appendChild(row);
    };
    var check = function () { if (!box.isConnected) return; var s = st(); if (!s) return; if (ok(s)) { box.remove(); return; } paint(s); };
    document.addEventListener('visibilitychange', function () { if (!document.hidden) check(); });
    paint(s0);
    document.documentElement.appendChild(box);
  }
  // Trong APK: WebView không có Notification API và không tự lưu tệp blob, nên chuyển sang Java qua ApkNative
  function saveLink(a) {
    var href = a.href || '';
    if (!/^(blob:|data:)/.test(href)) {
      if (/^https?:/.test(href) && window.ApkNative && ApkNative.downloadUrl) {
        try { ApkNative.downloadUrl(href, a.getAttribute('download') || ''); return true; } catch (e) {}
      }
      return false;
    }
    var name = a.getAttribute('download') || 'tep';
    fetch(href).then(function (r) { return r.blob(); }).then(function (blob) {
      var fr = new FileReader();
      fr.onload = function () {
        var s = String(fr.result);
        ApkNative.saveFile(s.slice(s.indexOf(',') + 1), name, blob.type || 'application/octet-stream');
      };
      fr.readAsDataURL(blob);
    }).catch(function (err) { ApkNative.toast('Không lưu được tệp: ' + ((err && err.message) || err)); });
    return true;
  }
  function dlHandler(e) {
    var a = e.target && e.target.closest && e.target.closest('a[download]');
    if (a && saveLink(a)) { e.preventDefault(); e.stopPropagation(); }
  }
  function nativeWeb() {
    if (!window.ApkNative) return;
    var granted = function () { try { return !!JSON.parse(ApkNative.status()).notif; } catch (e) { return false; } };
    var denied = false, waiting = null;
    function Notif(title, opts) {
      try { ApkNative.showNotification(String(title), String((opts && opts.body) || '')); } catch (e) {}
    }
    Object.defineProperty(Notif, 'permission', { configurable: true, get: function () { return granted() ? 'granted' : (denied ? 'denied' : 'default'); } });
    Notif.requestPermission = function (cb) {
      return new Promise(function (resolve) {
        var done = function (r) { if (typeof cb === 'function') cb(r); resolve(r); };
        if (granted()) { done('granted'); return; }
        waiting = function (ok) { waiting = null; denied = !ok; done(ok ? 'granted' : 'denied'); };
        ApkNative.requestNotif();
      });
    };
    window.__apkNotifWait = function (ok) { if (waiting) waiting(ok); };
    window.Notification = Notif;
    if (window.__apkDl) document.removeEventListener('click', window.__apkDl, true);
    window.__apkDl = dlHandler;
    document.addEventListener('click', dlHandler, true);
    var P = HTMLAnchorElement.prototype;
    if (!P.__apkClick) P.__apkClick = P.click;
    var origClick = P.__apkClick;
    P.click = function () {
      if (this.hasAttribute('download') && saveLink(this)) return;
      return origClick.apply(this, arguments);
    };
  }

  // Thông báo phát media có nút điều khiển (chỉ trong APK): theo dõi video/audio đang phát rồi gửi sang Java
  function nativeMedia() {
    if (!window.ApkNative) return;
    var mediaEl = null, mediaOff = false;
    var handlers = function () { return window.__apkMH || {}; };
    var playEl = function (m) { var p = m.play(); if (p && p.catch) p.catch(function () {}); };
    var hide = function () { mediaEl = null; try { ApkNative.hideMedia(); } catch (e) {} };
    var absUrl = function (u) { try { return new URL(u, location.href).href; } catch (e) { return ''; } };
    // Ảnh bìa của chính video: ưu tiên metadata artwork lớn nhất của trang, nếu không có thì lấy poster của video
    var artOf = function (el) {
      var md = navigator.mediaSession && navigator.mediaSession.metadata;
      var list = (md && md.artwork) || [], best = '', bestSize = -1;
      for (var i = 0; i < list.length; i++) {
        var a = list[i];
        if (!a || !a.src) continue;
        var sz = parseInt(String(a.sizes || '0').split('x')[0], 10) || 0;
        if (sz >= bestSize) { best = a.src; bestSize = sz; }
      }
      if (!best && el.poster) best = el.poster;
      return best ? absUrl(best) : '';
    };
    var push = function (el) {
      var md = navigator.mediaSession && navigator.mediaSession.metadata;
      var h = handlers();
      try {
        ApkNative.showMedia(String((md && md.title) || document.title || 'Đang phát'),
          String((md && (md.artist || md.album)) || ''), !el.paused, !!h.previoustrack, !!h.nexttrack, artOf(el));
      } catch (e) {}
    };
    var onMedia = function (e) {
      var el = e.target;
      if (!el || (el.tagName !== 'VIDEO' && el.tagName !== 'AUDIO')) return;
      if (e.type === 'ended' || e.type === 'emptied') { if (el === mediaEl) hide(); return; }
      if (e.type === 'play' || e.type === 'playing') mediaOff = false;
      if (mediaOff) return;
      mediaEl = el;
      push(el);
    };
    ['play', 'playing', 'pause', 'ended', 'emptied'].forEach(function (ev) {
      if (window.__apkMev) document.removeEventListener(ev, window.__apkMev, true);
      document.addEventListener(ev, onMedia, true);
    });
    window.__apkMev = onMedia;
    // Bắt setActionHandler để biết trang có nút bài trước / bài sau (previoustrack, nexttrack) hay không
    try {
      var ms = navigator.mediaSession;
      if (ms && ms.setActionHandler && !ms.__apkWrapped) {
        var orig = ms.setActionHandler;
        ms.setActionHandler = function (action, fn) {
          var r = orig.call(ms, action, fn);
          window.__apkMH = window.__apkMH || {};
          window.__apkMH[action] = fn || null;
          return r;
        };
        ms.__apkWrapped = true;
      }
    } catch (e) {}
    // Java gọi khi người dùng bấm nút trên thông báo, hoặc từ tai nghe / màn hình khóa
    window.__apkMedia = function (act) {
      if (act === 'stop') { var s = mediaEl; mediaOff = true; hide(); if (s) s.pause(); return; }
      var el = (mediaEl && document.contains(mediaEl)) ? mediaEl : null;
      if (!el) return;
      var h = handlers();
      var run = function (k) { try { h[k]({ action: k }); } catch (e) {} };
      if (act === 'play') playEl(el);
      else if (act === 'pause') el.pause();
      else if (act === 'toggle') { if (el.paused) playEl(el); else el.pause(); }
      else if (act === 'prev') { if (h.previoustrack) run('previoustrack'); else el.currentTime = Math.max(0, el.currentTime - 10); }
      else if (act === 'next') { if (h.nexttrack) run('nexttrack'); else el.currentTime += 10; }
    };
  }

  // Bảng nhớ tạm: trong APK, navigator.clipboard của WebView không đáng tin, nên đọc/ghi qua Java (ApkNative)
  function nativeClipboard() {
    if (!window.ApkNative || !ApkNative.readClipboard) return;
    var clip = {
      readText: function () {
        return new Promise(function (res, rej) { try { res(String(ApkNative.readClipboard() || '')); } catch (e) { rej(e); } });
      },
      writeText: function (t) {
        return new Promise(function (res, rej) { try { ApkNative.writeClipboard(String(t)); res(); } catch (e) { rej(e); } });
      }
    };
    try { Object.defineProperty(navigator, 'clipboard', { value: clip, configurable: true }); } catch (e) { try { navigator.clipboard = clip; } catch (e2) {} }
  }
  // Nút chặn quảng cáo: hiện đến khi bấm một lần. Bấm xong thì bật chặn, nút ẩn vĩnh viễn (việc chặn vẫn chạy)
  function adBlockBtn() {
    if (!window.ApkNative || !ApkNative.adblockState) return;
    var st = -1;
    try { st = ApkNative.adblockState(); } catch (e) { return; }
    if (st !== 0 || document.getElementById('apk-adb')) return;
    var b = mk('button', 'position:fixed;top:calc(env(safe-area-inset-top,0px) + 8px);right:8px;z-index:2147483600;background:rgba(0,0,0,.6);color:#fff;border:0;border-radius:99px;padding:7px 12px;font:600 12px sans-serif;box-shadow:0 2px 8px rgba(0,0,0,.35);cursor:pointer', 'Chặn quảng cáo');
    b.id = 'apk-adb';
    b.onclick = function () {
      try { ApkNative.enableAdblock(); } catch (e) { return; }
      b.remove();
      try { ApkNative.toast('Đã bật chặn quảng cáo'); } catch (e) {}
    };
    document.documentElement.appendChild(b);
  }
  // Ẩn quảng cáo khi đã bật chặn: liên kết, khung hoặc ảnh trỏ tới tên miền bị chặn, hoặc có chữ cờ bạc
  // (alt, tiêu đề, liên kết). Ẩn cả khối bọc quanh (kể cả nút đóng X nằm cạnh), không chỉ riêng liên kết
  function adCosmetic() {
    if (!window.ApkNative || !ApkNative.isAdHost || !ApkNative.adblockState) return;
    var on = false;
    try { on = ApkNative.adblockState() === 1; } catch (e) { return; }
    if (!on) return;
    var GAMBLE = /nhà cái|nha cai|casino|baccarat|nổ hũ|\bno hu\b|bắn cá|\bban ca\b|đá gà|cá cược|cược|sòng bạc|i9\.top|bom88|bu88|go88|hobet|hdbet|789bet|8xbet|fb88|\b3bet\b|nạp rút|rút tiền|lô đề|đánh đề|cá độ|tài xỉu|đánh bạc|xổ số|siêu tốc|\bfly88|\bshbet|\bsh88|\bok9|\bhi88|\bqq88|\bxx8|\bu888|\bad88|\bvn88|\bkubet|\bok88|\bbk8|\bmb66|\b88bet/;
    var cache = Object.create(null);
    var bad = function (u) {
      var h = '';
      try { h = new URL(u, location.href).hostname; } catch (e) { return false; }
      if (!h || h === location.hostname) return false;
      if (!(h in cache)) { try { cache[h] = !!ApkNative.isAdHost(h); } catch (e) { cache[h] = false; } }
      return cache[h];
    };
    var hideBox = function (el, exact) {
      var box = (exact ? el : ((el.closest && el.closest('a')) || el));
      // Với lớp quảng cáo xác định trong DOM, chỉ ẩn đúng node để không che mất trình phát cha.
      if (!exact) for (var k = 0; k < 2; k++) {
        var p = box.parentElement;
        if (!p || p === document.body || p === document.documentElement) break;
        var fixedP = getComputedStyle(p).position === 'fixed' || getComputedStyle(p).position === 'sticky';
        if (!fixedP && p.querySelectorAll('a,button,input,select,textarea,iframe,video').length <= 1 && p.textContent.trim().length < 20) box = p; else break;
      }
      box.setAttribute('data-apk-ad', '1');
      box.style.setProperty('display', 'none', 'important');
    };
    var blockedUrl = function (u) { return !!u && bad(u); };
    // Liên kết ra tên miền khác trang đang mở
    var host0 = location.hostname;
    var crossSite = function (u) {
      var h = '';
      try { h = new URL(u, location.href).hostname; } catch (e) { return false; }
      return !!h && h !== host0 && h.slice(-host0.length - 1) !== '.' + host0 && host0.slice(-h.length - 1) !== '.' + h;
    };
    var userActive = function () { return !!(navigator.userActivation && navigator.userActivation.isActive); };
    // Banner ngang (rộng gấp ≥3 lần cao, đủ lớn): thường là dải quảng cáo; ảnh bìa phim (dọc hoặc 16:9) không đạt
    var wideBanner = function (img) {
      var r = img.getBoundingClientRect();
      return r.width >= 150 && r.height > 0 && r.width / r.height >= 3;
    };
    // Khối cố định ngoài cùng chứa phần tử; bỏ qua khối có trình phát hoặc ô nhập
    var fixedRoot = function (el) {
      var root = null;
      for (var p = el; p && p !== document.documentElement; p = p.parentElement) {
        if (getComputedStyle(p).position === 'fixed') root = p;
      }
      return root && root !== document.body ? root : null;
    };
    // Pop-up: khối cố định đủ lớn (phủ gần hết chiều ngang và ít nhất 1/4 chiều cao).
    // Thanh đầu/đáy trang cố định thấp hơn nhiều nên không bị nhầm.
    var popupRoot = function (el) {
      var root = fixedRoot(el);
      if (!root || root.querySelector('video,input,textarea,select')) return null;
      var r = root.getBoundingClientRect();
      return r.width >= innerWidth * 0.6 && r.height >= innerHeight * 0.25 ? root : null;
    };
    // Đóng pop-up: ẩn khối đó, ẩn lớp nền mờ phủ màn hình (không có liên kết), mở lại cuộn nếu trang đã khóa cuộn
    var closePopup = function (root) {
      hideBox(root, true);
      document.querySelectorAll('body *').forEach(function (el) {
        if (getComputedStyle(el).position !== 'fixed' || el.closest('[data-apk-ad]')) return;
        var r = el.getBoundingClientRect();
        if (r.width >= innerWidth * 0.9 && r.height >= innerHeight * 0.9 && !el.querySelector('a[href],video,input,textarea,select')) hideBox(el, true);
      });
      [document.body, document.documentElement].forEach(function (el) {
        if (getComputedStyle(el).overflow === 'hidden') el.style.setProperty('overflow', 'auto', 'important');
      });
    };
    // Banner dính ở đáy màn hình có liên kết ra ngoài: trả về khối cố định đó để ẩn cả khối (kể cả nút X).
    // Chỉ xét khối dính đáy, để không ẩn nhầm thanh menu dính đỉnh của trang.
    var bottomBanner = function (el) {
      var box = null;
      for (var p = el; p && p !== document.documentElement; p = p.parentElement) {
        if (getComputedStyle(p).position === 'fixed') box = p;
      }
      if (!box || box === document.body) return null;
      var r = box.getBoundingClientRect();
      var atBottom = r.bottom >= window.innerHeight * 0.85 && r.height > 0 && r.height <= window.innerHeight * 0.25;
      return atBottom && !box.querySelector('video,input,textarea,select') ? box : null;
    };
    // Chặn pop-up/pop-under khi đích đến đã có trong danh sách quảng cáo.
    try {
      var originalOpen = window.open;
      window.open = function (url) {
        if (blockedUrl(url) || (crossSite(url) && (C.multi || !userActive()))) return null; // pop-up ra tên miền khác: ứng dụng nhiều trang chặn hẳn; các chế độ khác chỉ chặn khi không do người dùng bấm
        return originalOpen.apply(window, arguments);
      };
    } catch (e) {}
    document.addEventListener('click', function (ev) {
      var a = ev.target && ev.target.closest ? ev.target.closest('a[href]') : null;
      if (a && blockedUrl(a.href)) {
        ev.preventDefault();
        ev.stopImmediatePropagation();
      }
    }, true);
    var adSelectors = 'ins.adsbygoogle,.adsbygoogle,.ad-container,.ad-banner,.advertisement,.advertising,[data-ad-slot],[data-google-query-id],.google-auto-placed,#google_ads_iframe,.jw-ad,.jw-ad-display-container';
    // Ẩn ngay bằng CSS: vùng quảng cáo đã biết không hiện ra, không chờ JS quét xong
    addStyle(adSelectors + '{display:none!important}');
    var TARGETS = 'a[href],iframe[src],img,script[src],' + adSelectors;
    // Kiểm tra một phần tử và ẩn ngay nếu là quảng cáo
    var check = function (el) {
      if (!el || el.nodeType !== 1 || !el.matches || !el.matches(TARGETS)) return;
      if (el.closest && el.closest('[data-apk-ad]')) return;
      var u = el.tagName === 'A' ? el.getAttribute('href') : (el.getAttribute('src') || el.getAttribute('href'));
      var txt = [el.getAttribute('alt'), el.getAttribute('title'), el.getAttribute('aria-label'), u,
        el.tagName === 'A' ? (el.textContent || '').slice(0, 200) : ''].join(' ').toLowerCase();
      if (el.matches(adSelectors)) hideBox(el, true);
      else if ((u && blockedUrl(u)) || GAMBLE.test(txt)) { hideBox(el, false); var pr0 = popupRoot(el); if (pr0) closePopup(pr0); }
      else if (el.tagName === 'A' && u && crossSite(u)) { var bb = bottomBanner(el); if (bb) hideBox(bb, true); }
      else if (el.tagName === 'IMG' && el.closest && el.closest('a[href]') && crossSite(el.closest('a[href]').href)) {
        var lk = el.closest('a[href]');
        var pr = popupRoot(el);
        if (pr) closePopup(pr);                              // ảnh quảng cáo trong pop-up: đóng cả pop-up và lớp nền
        else if (!el.__apkW) {                               // banner ngang: chờ ảnh tải để đo đúng kích thước
          el.__apkW = 1;
          var tryW = function () { if (wideBanner(el)) hideBox(lk, true); };
          tryW(); el.addEventListener('load', tryW);
        }
      }
    };
    var sweep = function () { document.querySelectorAll(TARGETS).forEach(check); };
    // Lớp nền trống phủ màn hình, nút "Tắt QC": ẩn luôn. Chỉ kiểm tra phần tử mới chèn hoặc vừa đổi class/id để không làm chậm trang.
    var emptyBackdrop = function (el) {
      if (el === document.body || el === document.documentElement || getComputedStyle(el).position !== 'fixed') return;
      var r = el.getBoundingClientRect();
      if (r.width < innerWidth * 0.9 || r.height < innerHeight * 0.9) return;
      if (el.querySelector('a,button,input,select,textarea,video,iframe,img,[role=button]') || el.textContent.trim()) return;
      hideBox(el, true);
    };
    var adControl = function (el) {
      if (el.children.length > 2) return;
      var t = (el.textContent || '').replace(/\s+/g, ' ').trim();
      if (t.length > 0 && t.length <= 24 && /^tắt\s*qc\b/i.test(t)) hideBox(el, true);
    };
    var pendingFull = [], fullT = 0;
    var flushFull = function () {
      fullT = 0;
      var items = pendingFull; pendingFull = [];
      items.forEach(function (it) {
        var n = it.n;
        if (!n || n.nodeType !== 1) return;
        var list = it.self ? [n] : [n].concat(Array.prototype.slice.call(n.querySelectorAll('*')));
        list.forEach(function (el) {
          if (el.closest && el.closest('[data-apk-ad]')) return;
          adControl(el); emptyBackdrop(el);
        });
      });
    };
    var scheduleFull = function (n, self) { pendingFull.push({ n: n, self: !!self }); if (!fullT) fullT = setTimeout(flushFull, 300); };
    sweep();
    scheduleFull(document.body);
    // Quét lại sau khi danh sách native được nạp và quảng cáo tải bất đồng bộ.
    [450, 1200, 2800].forEach(function (ms) { setTimeout(sweep, ms); });
    // Phần tử mới được kiểm tra ngay khi xuất hiện (trước khi vẽ), không đợi debounce.
    try {
      new MutationObserver(function (muts) {
        muts.forEach(function (m) {
          if (m.type === 'attributes') { check(m.target); scheduleFull(m.target, true); return; }
          m.addedNodes.forEach(function (n) {
            if (n.nodeType !== 1) return;
            check(n);
            scheduleFull(n);
            if (n.querySelectorAll) n.querySelectorAll(TARGETS).forEach(check);
          });
        });
      }).observe(document.documentElement, { childList: true, subtree: true, attributes: true, attributeFilter: ['href', 'src', 'alt', 'title', 'class', 'id'] });
    } catch (e) {}
  }

  // Chất lượng cao nhất (JW Player nằm trong trang): khi bắt đầu phát, chọn mức phân giải lớn nhất mà nguồn cung cấp.
  // Nếu nguồn không có 4K thì không có gì để chọn; player trong iframe khác domain không điều khiển được.
  var pickedQuality = false;
  function bestQuality() {
    if (pickedQuality) return;
    try {
      var jw = typeof window.jwplayer === 'function' ? window.jwplayer() : null;
      if (!jw || typeof jw.getQualityLevels !== 'function' || typeof jw.setCurrentQuality !== 'function') return;
      var levels = jw.getQualityLevels() || [], best = null, bh = 0;
      levels.forEach(function (l) {
        var lab = String(l.label || ''), h = Number(l.height) || 0;
        if (!h) h = /4k/i.test(lab) ? 2160 : (/2k/i.test(lab) ? 1440 : (parseInt(lab, 10) || 0));
        if (h > bh) { bh = h; best = l; }
      });
      if (best && bh > 0 && typeof best.index === 'number') { jw.setCurrentQuality(best.index); pickedQuality = true; }
    } catch (e) {}
  }
  document.addEventListener('play', bestQuality, true);

  // Cử chỉ video: chạm đúp hai bên để tua 10 giây; giữ để phát x2.
  // Không chặn thanh tiến trình và không để double-tap tiếp tục kích hoạt hành vi mặc định của player.
  function videoGestures() {
    // Bỏ lớp highlight xanh mặc định của WebView khi chạm vào video (luôn áp dụng, không phụ thuộc anticopy).
    addStyle('*{-webkit-tap-highlight-color:transparent!important}');
    var SEEK = 10, HOLD = 350, DBL = 320, DIST = 64, MOVE = 12;
    var tip = null, last = null, cur = null;
    var showTip = function (v, text, sticky) {
      if (!tip) {
        tip = mk('div', 'position:fixed;z-index:2147483500;pointer-events:none;padding:8px 16px;border-radius:99px;background:rgba(0,0,0,.72);color:#fff;font:700 16px sans-serif;transform:translate(-50%,-50%);opacity:0;transition:opacity .18s');
        document.documentElement.appendChild(tip);
      }
      var r = v ? v.getBoundingClientRect() : { left: 0, top: 0, width: window.innerWidth, height: window.innerHeight };
      tip.textContent = text;
      tip.style.left = (r.left + r.width / 2) + 'px';
      tip.style.top = (r.top + r.height / 2) + 'px';
      tip.style.opacity = '1';
      clearTimeout(tip._t);
      if (!sticky) tip._t = setTimeout(function () { tip.style.opacity = '0'; }, 700);
    };
    var hideTip = function () { if (tip) { clearTimeout(tip._t); tip.style.opacity = '0'; } };
    var videoAt = function (x, y) {
      var vs = document.querySelectorAll('video');
      for (var i = 0; i < vs.length; i++) {
        var r = vs[i].getBoundingClientRect();
        if (r.width > 0 && r.height > 0 && x >= r.left && x <= r.right && y >= r.top && y <= r.bottom) return vs[i];
      }
      return null;
    };
    var seek = function (v, delta) {
      try {
        if (!v || v.readyState < 1) return false;
        var now = Number(v.currentTime) || 0;
        var target = now + delta;
        if (v.seekable && v.seekable.length) {
          var range = -1;
          for (var i = 0; i < v.seekable.length; i++) {
            if (now >= v.seekable.start(i) - 0.25 && now <= v.seekable.end(i) + 0.25) { range = i; break; }
          }
          if (range < 0) range = delta < 0 ? 0 : v.seekable.length - 1;
          target = Math.max(v.seekable.start(range), Math.min(v.seekable.end(range), target));
        } else if (isFinite(v.duration)) {
          target = Math.max(0, Math.min(v.duration, target));
        } else {
          return false;
        }
        v.currentTime = target;
        return true;
      } catch (err) { return false; }
    };
    var endHold = function () {
      if (!cur) return;
      clearTimeout(cur.timer);
      if (cur.held) { try { cur.v.playbackRate = cur.rate; } catch (e) {} hideTip(); }
      cur = null;
    };
    var suppress = function (e) {
      if (e.cancelable) e.preventDefault();
      e.stopPropagation();
      if (e.stopImmediatePropagation) e.stopImmediatePropagation();
    };
    document.addEventListener('pointerdown', function (e) {
      if (e.target && e.target.closest && e.target.closest('[data-apk-ps],button,a,input,select,textarea,[role="button"],[role="slider"],.vjs-control,.jw-controlbar,.plyr__controls')) { last = null; return; }
      var v = videoAt(e.clientX, e.clientY);
      if (!v) { last = null; return; }
      var r = v.getBoundingClientRect();
      // Chừa phần dưới cho thanh tua và các nút điều khiển gốc của website.
      if (e.clientY > r.top + r.height * 0.78) { last = null; return; }
      var side = e.clientX < r.left + r.width / 2 ? -1 : 1;
      var now = Date.now();
      if (last && last.v === v && last.side === side && now - last.t <= DBL &&
          Math.abs(e.clientX - last.x) <= DIST && Math.abs(e.clientY - last.y) <= DIST) {
        clearTimeout(last.timer);
        last = null;
        endHold();
        suppress(e);
        showTip(v, (seek(v, side * SEEK) ? (side > 0 ? '+' : '-') + SEEK + 's' : 'Không thể tua'));
        return;
      }
      endHold();
      var cand = { v: v, x: e.clientX, y: e.clientY, side: side, t: now, held: false, rate: v.playbackRate, timer: null };
      cand.timer = setTimeout(function () {
        if (cur !== cand) return;
        cand.held = true;
        try { cand.rate = v.playbackRate; v.playbackRate = 2; showTip(v, '▶▶ Đang tua x2', true); } catch (err) {}
      }, HOLD);
      cur = cand;
      last = cand;
    }, true);
    document.addEventListener('pointerup', function () { endHold(); }, true);
    document.addEventListener('pointercancel', function () { endHold(); last = null; }, true);
    document.addEventListener('pointermove', function (e) {
      if (cur && !cur.held && (Math.abs(e.clientX - cur.x) > MOVE || Math.abs(e.clientY - cur.y) > MOVE)) {
        clearTimeout(cur.timer);
        cur = null;
        last = null;
      }
    }, true);
    // API dùng cho lớp fullscreen Android (khi video nằm trong WebChromeClient custom view).
    var seekActiveRaw = function (delta) {
      var amount = Number(delta) || 0, chosen = null;
      var scan = function (doc, depth) {
        if (!doc || depth > 3 || chosen) return;
        try {
          var vs = doc.querySelectorAll('video');
          for (var i = 0; i < vs.length; i++) if (!vs[i].paused && !vs[i].ended && vs[i].readyState >= 1) { chosen = vs[i]; break; }
          if (!chosen) for (var j = 0; j < vs.length; j++) if (vs[j].readyState >= 1) { chosen = vs[j]; break; }
          if (chosen) return;
          var frames = doc.querySelectorAll('iframe');
          for (var k = 0; k < frames.length && !chosen; k++) {
            try { if (frames[k].contentDocument) scan(frames[k].contentDocument, depth + 1); } catch (e) {}
          }
        } catch (e) {}
      };
      // Ưu tiên JW Player API khi player được nhúng trực tiếp và công khai API ở trang hiện tại.
      try {
        var jwSeek = typeof window.jwplayer === 'function' ? window.jwplayer() : null;
        if (jwSeek && typeof jwSeek.getPosition === 'function' && typeof jwSeek.seek === 'function') {
          var pos = Number(jwSeek.getPosition());
          if (isFinite(pos)) { jwSeek.seek(Math.max(0, pos + amount)); return true; }
        }
      } catch (e) {}
      scan(document, 0);
      return chosen ? seek(chosen, amount) : false;
    };
    window.__apkSeekActiveVideo = function (delta) {
      var ok = seekActiveRaw(delta);
      if (ok) { showTip(null, (Number(delta) > 0 ? '+' : '-') + Math.abs(Number(delta)) + 's'); return true; }
      var f = findEmbeddedPlayerFrame() || document.querySelector('iframe[src]'), host = '';
      try { host = f && f.src ? new URL(f.src).hostname : ''; } catch (e) {}
      showTip(null, 'Không tua được' + (host ? ' · player ở ' + host : ' · video không nằm trong trang'));
      return false;
    };
    var fullscreenRateVideo = null, fullscreenOriginalRate = 1;
    var fullscreenRateJw = null, fullscreenOriginalJwRate = 1;
    window.__apkSetActiveVideoRate = function (rate) {
      var requested = Number(rate) || 1, chosen = null;
      var scanRate = function (doc, depth) {
        if (!doc || depth > 3 || chosen) return;
        try {
          var vs = doc.querySelectorAll('video');
          for (var i = 0; i < vs.length; i++) {
            if (!vs[i].paused && !vs[i].ended && vs[i].readyState >= 1) { chosen = vs[i]; break; }
          }
          if (!chosen) for (var j = 0; j < vs.length; j++) if (vs[j].readyState >= 1) { chosen = vs[j]; break; }
          if (chosen) return;
          var frames = doc.querySelectorAll('iframe');
          for (var k = 0; k < frames.length && !chosen; k++) {
            try { if (frames[k].contentDocument) scanRate(frames[k].contentDocument, depth + 1); } catch (e) {}
          }
        } catch (e) {}
      };
      if (requested > 1) {
        // JW Player 8 có API riêng để đổi tốc độ; dùng trước khi thử HTMLMediaElement.
        try {
          var jw = typeof window.jwplayer === 'function' ? window.jwplayer() : null;
          if (jw && typeof jw.setPlaybackRate === 'function') {
            fullscreenOriginalJwRate = (typeof jw.getPlaybackRate === 'function' && Number(jw.getPlaybackRate()) > 0)
              ? Number(jw.getPlaybackRate()) : 1;
            jw.setPlaybackRate(requested);
            fullscreenRateJw = jw;
            return true;
          }
        } catch (e) { fullscreenRateJw = null; }
        scanRate(document, 0);
        if (!chosen) return false;
        fullscreenRateVideo = chosen;
        fullscreenOriginalRate = Number(chosen.playbackRate) || 1;
        try { chosen.playbackRate = requested; return true; } catch (e) { return false; }
      }
      var restored = false;
      if (fullscreenRateJw) {
        try { fullscreenRateJw.setPlaybackRate(fullscreenOriginalJwRate); restored = true; } catch (e) {}
        fullscreenRateJw = null;
      }
      if (fullscreenRateVideo) {
        try { fullscreenRateVideo.playbackRate = fullscreenOriginalRate; restored = true; } catch (e) {}
        fullscreenRateVideo = null;
      }
      return restored;
    };
  }

  // Cửa sổ nổi (mini player): đang phát mà cuộn video đi khỏi màn hình thì video thu nhỏ thành cửa sổ nổi ở góc.
  // Video không bị chuyển sang chỗ khác trong DOM (chuyển chỗ sẽ dừng phát), chỉ đổi kiểu hiển thị và để lại khối giữ chỗ.
  function miniPlayer() {
    if (!('IntersectionObserver' in window)) return;
    var W = 200, states = new Map(), scanT = null;
    var clamp = function (x, a, b) { return Math.max(a, Math.min(b, x)); };
    var place = function (s) {
      s.v.style.setProperty('left', s.x + 'px', 'important');
      s.v.style.setProperty('top', s.y + 'px', 'important');
      if (s.ov) { s.ov.style.left = s.x + 'px'; s.ov.style.top = s.y + 'px'; }
    };
    var syncBtn = function (s) { if (s.pp) s.pp.textContent = s.v.paused ? '▶' : '❚❚'; };
    var io = new IntersectionObserver(function (entries) {
      entries.forEach(function (en) {
        var s = null;
        states.forEach(function (st) { if (st.v === en.target || st.ph === en.target) s = st; });
        if (!s) return;
        if (en.target === s.v && en.isIntersecting) s.seen = true;
        if (!s.mini && en.target === s.v && !en.isIntersecting && s.seen && !s.v.paused && !s.v.ended && Date.now() > s.cool) enterMini(s);
        else if (s.mini && en.target === s.ph && en.isIntersecting && en.intersectionRatio >= 0.5) exitMini(s);
      });
    }, { threshold: [0, 0.5] });

    var stateOf = function (v) {
      var s = states.get(v);
      if (s) return s;
      s = { v: v, mini: false, seen: false, ph: null, ov: null, pp: null, orig: '', x: 0, y: 0, w: W, h: 112, cool: 0 };
      states.set(v, s);
      v.addEventListener('ended', function () { if (s.mini) exitMini(s); });
      v.addEventListener('play', function () { syncBtn(s); });
      v.addEventListener('pause', function () { syncBtn(s); });
      io.observe(v);
      return s;
    };

    var enterMini = function (s) {
      var v = s.v, r = v.getBoundingClientRect();
      if (!v.parentNode || !(r.width > 0)) return;
      s.mini = true;
      s.orig = v.getAttribute('style') || '';
      s.w = W;
      s.h = Math.round(W * r.height / r.width) || 112;
      s.x = Math.max(8, window.innerWidth - W - 12);
      s.y = Math.max(8, window.innerHeight - s.h - 90);
      var ph = document.createElement('div');
      ph.style.cssText = 'display:block;width:' + r.width + 'px;height:' + r.height + 'px';
      v.parentNode.insertBefore(ph, v);
      s.ph = ph;
      v.style.cssText = (s.orig ? s.orig + ';' : '') + 'position:fixed !important;width:' + s.w + 'px !important;height:' + s.h +
        'px !important;z-index:2147483400 !important;margin:0 !important;border-radius:12px;box-shadow:0 6px 20px rgba(0,0,0,.45);background:#000;object-fit:contain;pointer-events:none';
      place(s);

      var ov = document.createElement('div');
      ov.setAttribute('data-apk-mini', '1');
      ov.style.cssText = 'position:fixed;z-index:2147483401;width:' + s.w + 'px;height:' + s.h + 'px;border-radius:12px;touch-action:none;cursor:move';
      var bar = document.createElement('div');
      bar.style.cssText = 'position:absolute;left:0;right:0;bottom:0;display:flex;justify-content:space-between;align-items:center;gap:4px;padding:4px 6px;background:linear-gradient(transparent,rgba(0,0,0,.6));border-radius:0 0 12px 12px';
      var mkb = function (label, fn) {
        var b = document.createElement('button');
        b.textContent = label;
        b.style.cssText = 'width:30px;height:30px;border:0;border-radius:99px;background:rgba(0,0,0,.55);color:#fff;font:700 14px sans-serif;padding:0;cursor:pointer';
        b.addEventListener('pointerdown', function (e) { e.stopPropagation(); });
        b.addEventListener('click', function (e) { e.stopPropagation(); fn(); });
        return b;
      };
      var pp = mkb('▶', function () {
        if (v.paused) { var p = v.play(); if (p && p.catch) p.catch(function () {}); } else v.pause();
      });
      var ex = mkb('⤢', function () { expand(s); });
      var cl = mkb('✕', function () { v.pause(); exitMini(s); });
      bar.appendChild(pp); bar.appendChild(ex); bar.appendChild(cl);
      ov.appendChild(bar);
      s.ov = ov; s.pp = pp;
      document.documentElement.appendChild(ov);
      syncBtn(s);

      // kéo để di chuyển; chạm (không kéo) để phát/tạm dừng
      var g = null;
      ov.addEventListener('pointerdown', function (e) {
        g = { x: e.clientX, y: e.clientY, sx: s.x, sy: s.y, moved: false };
        try { ov.setPointerCapture(e.pointerId); } catch (err) {}
      });
      ov.addEventListener('pointermove', function (e) {
        if (!g) return;
        if (Math.abs(e.clientX - g.x) > 6 || Math.abs(e.clientY - g.y) > 6) g.moved = true;
        if (!g.moved) return;
        s.x = clamp(g.sx + e.clientX - g.x, 0, window.innerWidth - s.w);
        s.y = clamp(g.sy + e.clientY - g.y, 0, window.innerHeight - s.h);
        place(s);
      });
      ov.addEventListener('pointerup', function () {
        if (g && !g.moved) {
          if (v.paused) { var p = v.play(); if (p && p.catch) p.catch(function () {}); } else v.pause();
        }
        g = null;
      });
      ov.addEventListener('pointercancel', function () { g = null; });

      io.unobserve(v);
      io.observe(ph);
    };

    var exitMini = function (s) {
      if (!s.mini) return;
      s.mini = false;
      if (s.ov) s.ov.remove();
      s.ov = null; s.pp = null;
      if (s.ph) { try { io.unobserve(s.ph); } catch (e) {} s.ph.remove(); }
      s.ph = null;
      if (s.orig) s.v.setAttribute('style', s.orig); else s.v.removeAttribute('style');
      io.observe(s.v);
      s.cool = Date.now() + 1500;
    };

    var expand = function (s) {
      if (s.ph && s.ph.scrollIntoView) s.ph.scrollIntoView({ block: 'center', behavior: 'smooth' });
      exitMini(s);
    };

    var scan = function () {
      document.querySelectorAll('video').forEach(stateOf);
      states.forEach(function (s) {
        if (!document.contains(s.v)) {
          if (s.ov) s.ov.remove();
          if (s.ph) s.ph.remove();
          try { io.unobserve(s.v); } catch (e) {}
          states.delete(s.v);
        }
      });
    };
    scan();
    try {
      new MutationObserver(function () { clearTimeout(scanT); scanT = setTimeout(scan, 300); })
        .observe(document.documentElement, { childList: true, subtree: true });
    } catch (e) {}
  }

  // Tìm iframe player hiển thị (nhiều website phim nhúng video từ domain khác).
  // Chỉ chọn iframe có dấu hiệu là player, tránh đưa iframe quảng cáo vào cửa sổ nổi.
  function findEmbeddedPlayerFrame() {
    var frames = document.querySelectorAll('iframe');
    for (var i = 0; i < frames.length; i++) {
      var f = frames[i], r = f.getBoundingClientRect();
      if (r.width < 120 || r.height < 70 || getComputedStyle(f).display === 'none' || getComputedStyle(f).visibility === 'hidden') continue;
      var p = f.parentElement;
      var hint = [f.id, f.className, f.title, f.getAttribute('src'), f.getAttribute('data-src'),
        p && p.id, p && p.className].join(' ').toLowerCase();
      if (/(player|video|embed|stream|media|watch|movie|anime|hls)/.test(hint)) return f;
    }
    return null;
  }

  // Khi vào PiP, chỉ giữ video hoặc iframe trình phát; khi thoát thì khôi phục style cũ.
  function pipMode() {
    addStyle('html.apk-pip,html.apk-pip body{background:#000!important;margin:0!important;width:100%!important;height:100%!important;overflow:hidden!important}' +
      'html.apk-pip body *{visibility:hidden!important}' +
      'html.apk-pip video.apk-pip-v,html.apk-pip iframe.apk-pip-frame{visibility:visible!important}' +
      'html.apk-pip iframe.apk-pip-frame{position:fixed!important;inset:0!important;width:100vw!important;height:100vh!important;max-width:none!important;max-height:none!important;border:0!important;margin:0!important;z-index:2147483647!important;background:#000!important}' +
      'html.apk-pip #apk-adb,html.apk-pip #apk-pip,html.apk-pip [data-apk-mini]{display:none!important}');
    var el = null, saved = null, kind = '';
    window.__apkPip = function (on) {
      var root = document.documentElement;
      if (on) {
        if (el) return true;
        var vs = document.querySelectorAll('video'), v = null;
        for (var i = 0; i < vs.length; i++) if (!vs[i].paused && !vs[i].ended) { v = vs[i]; break; }
        var target = v || findEmbeddedPlayerFrame();
        if (!target) return false;
        el = target;
        kind = v ? 'video' : 'frame';
        saved = target.getAttribute('style');
        if (kind === 'video') {
          target.classList.add('apk-pip-v');
          target.style.cssText = 'position:fixed!important;left:0!important;top:0!important;right:auto!important;bottom:auto!important;width:100vw!important;height:100vh!important;max-width:none!important;max-height:none!important;margin:0!important;z-index:2147483647!important;object-fit:contain!important;background:#000!important;border-radius:0!important;transform:none!important;box-shadow:none!important';
        } else {
          target.classList.add('apk-pip-frame');
          target.style.cssText = 'position:fixed!important;left:0!important;top:0!important;right:auto!important;bottom:auto!important;width:100vw!important;height:100vh!important;max-width:none!important;max-height:none!important;margin:0!important;padding:0!important;border:0!important;z-index:2147483647!important;background:#000!important';
        }
        root.classList.add('apk-pip');
        return true;
      }
      if (!el) { root.classList.remove('apk-pip'); return true; }
      root.classList.remove('apk-pip');
      el.classList.remove(kind === 'video' ? 'apk-pip-v' : 'apk-pip-frame');
      if (saved === null) el.removeAttribute('style'); else el.setAttribute('style', saved);
      el = null; saved = null; kind = '';
      return true;
    };
  }

  // Nút PiP nổi của APK: hiện với video đang phát hoặc iframe có dấu hiệu là trình phát.
  function pipButton() {
    if (!window.ApkNative || !ApkNative.enterPip) return;
    try { if (ApkNative.isPipSupported && !ApkNative.isPipSupported()) return; } catch (e) { return; }
    var b = mk('button', 'position:fixed;left:12px;bottom:calc(env(safe-area-inset-bottom,0px) + 76px);z-index:2147483600;background:rgba(18,18,28,.88);color:#fff;border:1px solid rgba(255,255,255,.22);border-radius:99px;padding:10px 15px;font:700 13px sans-serif;letter-spacing:.1px;box-shadow:0 3px 14px rgba(0,0,0,.4);cursor:pointer;display:none;touch-action:manipulation', '▣  Cửa sổ nổi');
    b.id = 'apk-pip';
    b.setAttribute('aria-label', 'Mở trình phát trong cửa sổ nổi');
    b.onclick = function (e) { if (e) { e.preventDefault(); e.stopPropagation(); } if (b.__dragged) { b.__dragged = false; return; } try { ApkNative.enterPip(); } catch (err) {} };
    // Có thể kéo nút PiP đến vị trí không che phụ đề hoặc điều khiển của trang.
    var drag = null;
    b.addEventListener('pointerdown', function(e) {
      drag = {x:e.clientX,y:e.clientY,left:b.getBoundingClientRect().left,top:b.getBoundingClientRect().top,moved:false};
      try { b.setPointerCapture(e.pointerId); } catch(err) {}
    });
    b.addEventListener('pointermove', function(e) {
      if (!drag) return;
      var dx=e.clientX-drag.x, dy=e.clientY-drag.y;
      if (Math.abs(dx)>5 || Math.abs(dy)>5) drag.moved=true;
      if (!drag.moved) return;
      b.style.left=Math.max(0,Math.min(innerWidth-b.offsetWidth,drag.left+dx))+'px';
      b.style.top=Math.max(0,Math.min(innerHeight-b.offsetHeight,drag.top+dy))+'px';
      b.style.right='auto'; b.style.bottom='auto';
    });
    b.addEventListener('pointerup', function(){ if(drag && drag.moved) b.__dragged=true; drag=null; });
    b.addEventListener('pointercancel', function(){drag=null;});
    document.documentElement.appendChild(b);
    window.__apkPipBtn = function (on) { b.style.display = on ? 'block' : 'none'; };
  }

  // Chế độ Nhiều trang web: màn hình chính là lưới ô (avatar + tên), chạm một ô để mở trang đó.
  // Trên trang web đã mở có nút phích cắm góc trên bên trái để quay lại lưới.
  var HOME = 'https://localhost/#grid';
  var PLUG_SVG = '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 2v5M15 2v5M7 7h10v4a5 5 0 0 1-10 0V7zM12 16v6"/></svg>';
  // Nút phích cắm: kéo đi đâu cũng được (mượt, giữ trong màn hình, nhớ vị trí).
  // Muốn về lưới thì chạm hai lần trong 2 giây; chạm một lần chỉ hiện gợi ý.
  function homeBtn() {
    if (!C.multi || document.getElementById('apk-home')) return;
    var SIZE = 44, MARGIN = 4, ARM_MS = 2000, DX = SIZE + 8;
    var b = mk('button', 'position:fixed;left:8px;top:calc(env(safe-area-inset-top,0px) + 8px);z-index:2147483600;width:' + SIZE + 'px;height:' + SIZE + 'px;padding:0;border:0;border-radius:99px;background:rgba(0,0,0,.62);color:#fff;display:flex;align-items:center;justify-content:center;box-shadow:0 2px 10px rgba(0,0,0,.4);cursor:pointer;touch-action:none;-webkit-user-select:none;user-select:none;-webkit-tap-highlight-color:transparent;will-change:transform;transition:background-color .2s ease,box-shadow .2s ease;transform:translate3d(0,0,0)');
    b.id = 'apk-home';
    b.setAttribute('aria-label', 'Chạm hai lần để chọn trang web khác');
    b.innerHTML = PLUG_SVG;
    var tip = mk('span', 'position:absolute;top:50%;left:' + DX + 'px;white-space:nowrap;padding:7px 12px;border-radius:99px;background:rgba(0,0,0,.72);color:#fff;font:600 13px system-ui,-apple-system,sans-serif;opacity:0;transform:translateY(-50%) scale(.92);transition:opacity .2s ease,transform .2s ease;pointer-events:none', 'Chạm lần nữa để chọn trang khác');
    b.appendChild(tip);
    document.documentElement.appendChild(b);

    var base = { l: 0, t: 0 }, pos = { x: 0, y: 0 }, drag = null, dragEnd = 0, armed = false, armT = 0, raf = 0;
    function paint() { raf = 0; b.style.transform = 'translate3d(' + pos.x + 'px,' + pos.y + 'px,0)'; }
    // Vị trí gốc (chưa kéo) để đổi tọa độ kéo ra vị trí trên màn hình
    function measure() { paint(); var r = b.getBoundingClientRect(); base = { l: r.left - pos.x, t: r.top - pos.y }; }
    function clamp(x, y) {
      return {
        x: Math.min(innerWidth - SIZE - MARGIN - base.l, Math.max(MARGIN - base.l, x)),
        y: Math.min(innerHeight - SIZE - MARGIN - base.t, Math.max(MARGIN - base.t, y))
      };
    }
    // Chỉ đổi transform theo khung hình (requestAnimationFrame) nên kéo không bị giật
    function place(x, y) {
      var p = clamp(x, y); pos.x = p.x; pos.y = p.y;
      if (!raf) raf = requestAnimationFrame(paint);
    }
    function save() { try { ls('__apk_plug', JSON.stringify({ x: Math.round(pos.x), y: Math.round(pos.y) })); } catch (e) {} }

    measure();
    try { var sv = JSON.parse(ls('__apk_plug') || 'null'); if (sv && isFinite(sv.x) && isFinite(sv.y)) place(sv.x, sv.y); } catch (e) {}
    paint();

    b.addEventListener('pointerdown', function (e) {
      drag = { id: e.pointerId, sx: e.clientX, sy: e.clientY, px: pos.x, py: pos.y, moved: false };
      try { b.setPointerCapture(e.pointerId); } catch (err) {}
    });
    b.addEventListener('pointermove', function (e) {
      if (!drag || e.pointerId !== drag.id) return;
      var dx = e.clientX - drag.sx, dy = e.clientY - drag.sy;
      if (!drag.moved && Math.abs(dx) + Math.abs(dy) < 6) return;   // dưới 6px là chạm, không phải kéo
      drag.moved = true; disarm();
      place(drag.px + dx, drag.py + dy);
    });
    function endPress() {
      if (!drag) return;
      var moved = drag.moved; drag = null;
      if (moved) { dragEnd = Date.now(); save(); }
    }
    b.addEventListener('pointerup', endPress);
    b.addEventListener('pointercancel', endPress);

    function arm() {
      armed = true; clearTimeout(armT);
      var onRight = b.getBoundingClientRect().left > innerWidth / 2;   // gợi ý hiện về phía còn chỗ
      tip.style.left = onRight ? 'auto' : DX + 'px';
      tip.style.right = onRight ? DX + 'px' : 'auto';
      tip.style.opacity = '1'; tip.style.transform = 'translateY(-50%) scale(1)';
      b.style.background = 'rgba(124,92,255,.92)';
      armT = setTimeout(disarm, ARM_MS);
    }
    function disarm() {
      armed = false; clearTimeout(armT);
      tip.style.opacity = '0'; tip.style.transform = 'translateY(-50%) scale(.92)';
      b.style.background = 'rgba(0,0,0,.62)';
    }
    b.addEventListener('click', function () {
      if (Date.now() - dragEnd < 400) return;   // vừa kéo xong thì không tính là chạm
      if (armed) { disarm(); location.href = HOME; return; }
      arm();
    });
    window.addEventListener('resize', function () { measure(); place(pos.x, pos.y); });
  }

  // Ảnh đại diện: ảnh đã tải lên; không có thì lấy biểu tượng của trang (cần mạng); không có nữa thì hiện chữ cái đầu
  function favUrl(u) {
    try { var h = new URL(u).hostname; return /\./.test(h) ? 'https://www.google.com/s2/favicons?sz=128&domain=' + encodeURIComponent(h) : ''; } catch (e) { return ''; }
  }
  function launcher() {
    var ov = mk('div', 'position:fixed;inset:0;z-index:2147483000;overflow-y:auto;-webkit-overflow-scrolling:touch;background:#07070d;color:#f4f4fb;font-family:system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;box-sizing:border-box;padding:calc(env(safe-area-inset-top,0px) + 56px) 14px calc(env(safe-area-inset-bottom,0px) + 24px)');
    ov.id = 'apk-launcher';
    ov.style.overscrollBehavior = 'contain';
    addStyle('#apk-launcher button{transition:transform .12s ease}#apk-launcher button:active{transform:scale(.95)}');
    var grid = mk('div', 'display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:12px');
    (C.sites || []).forEach(function (s) {
      var t = mk('button', 'appearance:none;margin:0;min-width:0;aspect-ratio:1/1;padding:10px 6px;border:1px solid rgba(255,255,255,.1);border-radius:22px;background:rgba(255,255,255,.05);color:inherit;font:inherit;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:9px;cursor:pointer');
      var av = mk('div', 'position:relative;width:64%;aspect-ratio:1/1;border-radius:24%;overflow:hidden;display:flex;align-items:center;justify-content:center;background:linear-gradient(135deg,#6366f1 0%,#a855f7 55%,#ec4899 100%);color:#fff;font-weight:800;font-size:26px');
      av.textContent = (String(s.name || '?').trim().charAt(0) || '?').toUpperCase();
      var src = s.icon || favUrl(s.url);
      if (src) {
        var im = document.createElement('img'); im.src = src; im.alt = '';
        im.style.cssText = s.icon ? 'position:absolute;inset:0;width:100%;height:100%;object-fit:cover'
          : 'position:absolute;inset:0;width:100%;height:100%;object-fit:contain;padding:18%;box-sizing:border-box;background:#fff';
        im.onerror = function () { this.remove(); };
        av.appendChild(im);
      }
      var nm = mk('span', 'max-width:100%;font-size:13px;font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis');
      nm.textContent = s.name || s.url;
      t.appendChild(av); t.appendChild(nm);
      t.onclick = function () { ls('__apk_last', s.url); location.href = s.url; };
      grid.appendChild(t);
    });
    ov.appendChild(grid);
    (document.body || document.documentElement).appendChild(ov);
    // Ghi #grid vào lịch sử: quay lại từ trang web sẽ về lưới, không tự mở trang lần trước
    try { history.replaceState(history.state, '', '#grid'); } catch (e) {}
  }
  function natives() {
    window.apkNotify = function (t, b) { try { if (window.ApkNative) ApkNative.showNotification(String(t), String(b)); } catch (e) {} };
    var syncMedia = function () {
      try {
        var media = document.querySelectorAll('video,audio');
        var on = [].some.call(media, function (m) { return !m.paused && !m.ended; });
        var videos = document.querySelectorAll('video');
        var vid = [].some.call(videos, function (m) { return !m.paused && !m.ended; });
        var hasVideo = videos.length > 0;
        var frame = !hasVideo ? !!findEmbeddedPlayerFrame() : false;
        var canPip = hasVideo || frame;
        if (window.ApkNative) {
          ApkNative.keepAlive(!!on);
          if (ApkNative.setPipVideo) ApkNative.setPipVideo(!!vid);
          if (ApkNative.setPipAvailable) ApkNative.setPipAvailable(canPip);
          if (window.__apkPipBtn) window.__apkPipBtn(canPip);
        }
      } catch (e) {}
    };
    window.__apkSyncMedia = syncMedia;
    ['play', 'playing', 'pause', 'ended', 'emptied', 'loadedmetadata', 'durationchange'].forEach(function (ev) { document.addEventListener(ev, syncMedia, true); });
    nativeWeb();
    nativeMedia();
    nativeClipboard();
    adBlockBtn();
    homeBtn();
    adCosmetic();
    // Ẩn nút chụp ảnh của website nằm đè góc phải khung phim; không đụng quyền camera của Android.
    function hidePlayerCaptureButton() {
      try {
        document.querySelectorAll('button,[role="button"],a').forEach(function(el) {
          var r=el.getBoundingClientRect();
          if (r.width < 24 || r.height < 24 || r.width > 100 || r.height > 100) return;
          var hint=[el.getAttribute('aria-label'),el.getAttribute('title'),el.getAttribute('data-title'),el.textContent].join(' ').toLowerCase();
          var svg=el.querySelector('svg');
          var icon=svg ? (svg.getAttribute('class')||'')+' '+(svg.innerHTML||'') : '';
          if (/(screenshot|take.?photo|capture|chụp ảnh|chup anh)/i.test(hint) ||
              (/(camera|photo|screenshot)/i.test(icon) && r.right > innerWidth*0.72 && r.top < innerHeight*0.65)) {
            el.style.setProperty('display','none','important');
          }
        });
      } catch(e) {}
    }
    hidePlayerCaptureButton();
    try { new MutationObserver(hidePlayerCaptureButton).observe(document.documentElement,{childList:true,subtree:true}); } catch(e) {}
    videoGestures();
    miniPlayer();
    pipMode();
    pipButton();
    // Tránh bỏ lỡ sự kiện play đã xảy ra trước lúc runtime được tiêm; theo dõi player được tạo động.
    syncMedia();
    try {
      var mediaObserverTimer = null;
      new MutationObserver(function () {
        clearTimeout(mediaObserverTimer);
        mediaObserverTimer = setTimeout(syncMedia, 180);
      }).observe(document.documentElement, { childList: true, subtree: true, attributes: true, attributeFilter: ['src', 'data-src', 'class', 'id', 'style'] });
    } catch (e) {}
  }
  natives();
  splash().then(pinGate).then(function () {
    if (C.target) { location.replace(C.target); return; }
    if (C.sites && C.sites.length) {
      // Mở thẳng trang lần trước (nếu bật). Khi bấm phích cắm (#grid) thì luôn hiện lưới.
      var last = C.rememberLast && location.hash !== '#grid' ? ls('__apk_last') : null;
      var hit = last ? C.sites.filter(function (s) { return s.url === last; })[0] : null;
      if (hit) { location.replace(hit.url); return; }
      launcher(); return;
    }
    if (C.enc) decryptHtml(C.enc).then(function (h) { document.open(); document.write(h); document.close(); guards(); natives(); });
  });
})();
