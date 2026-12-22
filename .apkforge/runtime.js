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
    if (!/^(blob:|data:)/.test(href)) return false;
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
  // Ẩn liên kết và khung trỏ tới tên miền bị chặn. Banner cờ bạc thường là ảnh bọc trong liên kết tới trang cờ bạc
  function adCosmetic() {
    if (!window.ApkNative || !ApkNative.isAdHost || !ApkNative.adblockState) return;
    var on = false;
    try { on = ApkNative.adblockState() === 1; } catch (e) { return; }
    if (!on) return;
    var cache = Object.create(null);
    var bad = function (u) {
      var h = '';
      try { h = new URL(u, location.href).hostname; } catch (e) { return false; }
      if (!h || h === location.hostname) return false;
      if (!(h in cache)) { try { cache[h] = !!ApkNative.isAdHost(h); } catch (e) { cache[h] = false; } }
      return cache[h];
    };
    var sweep = function () {
      document.querySelectorAll('a[href],iframe[src]').forEach(function (el) {
        if (el.getAttribute('data-apk-ad')) return;
        var u = el.tagName === 'A' ? el.getAttribute('href') : el.getAttribute('src');
        if (u && bad(u)) { el.setAttribute('data-apk-ad', '1'); el.style.setProperty('display', 'none', 'important'); }
      });
    };
    sweep();
    var t = null;
    try {
      new MutationObserver(function () { clearTimeout(t); t = setTimeout(sweep, 250); })
        .observe(document.documentElement, { childList: true, subtree: true, attributes: true, attributeFilter: ['href', 'src'] });
    } catch (e) {}
  }
  function natives() {
    window.apkNotify = function (t, b) { try { if (window.ApkNative) ApkNative.showNotification(String(t), String(b)); } catch (e) {} };
    var syncMedia = function () {
      try {
        var on = [].some.call(document.querySelectorAll('video,audio'), function (m) { return !m.paused && !m.ended; });
        if (window.ApkNative) ApkNative.keepAlive(!!on);
      } catch (e) {}
    };
    ['play', 'playing', 'pause', 'ended', 'emptied'].forEach(function (ev) { document.addEventListener(ev, syncMedia, true); });
    nativeWeb();
    nativeMedia();
    nativeClipboard();
    adBlockBtn();
    adCosmetic();
  }
  natives();
  splash().then(pinGate).then(function () {
    if (C.target) { location.replace(C.target); return; }
    if (C.enc) decryptHtml(C.enc).then(function (h) { document.open(); document.write(h); document.close(); guards(); natives(); });
  });
})();
