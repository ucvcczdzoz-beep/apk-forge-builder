#!/usr/bin/env python3
import json, os, re, shutil, subprocess, sys, zipfile, html
from pathlib import Path

bid = sys.argv[1]
B = Path('builds') / bid
cfg = json.loads((B / 'config.json').read_text('utf-8'))
W = Path('work')
shutil.rmtree(W, ignore_errors=True)
www = W / 'www'
(www / '__apk').mkdir(parents=True)
SCRIPT_CLOSE = '</scr' + 'ipt>'

def sh(cmd, cwd=None):
    print('>>', cmd, flush=True)
    subprocess.run(cmd, shell=True, check=True, cwd=cwd)

# ---------- 1. Nguon web ----------
mode = cfg['mode']
name_h = html.escape(cfg['appName'])
if mode == 'html':
    shutil.copy(B / 'index.html', www / 'index.html')
elif mode == 'zip':
    root = www.resolve()
    with zipfile.ZipFile(B / 'site.zip') as z:
        for m in z.infolist():
            if not str((www / m.filename).resolve()).startswith(str(root)):
                raise SystemExit('ZIP chua duong dan khong an toan')
        z.extractall(www)
    if not (www / 'index.html').exists():
        subs = [p for p in www.iterdir() if p.is_dir() and p.name != '__apk' and (p / 'index.html').exists()]
        if len(subs) != 1:
            raise SystemExit('ZIP khong co index.html')
        for item in list(subs[0].iterdir()):
            shutil.move(str(item), str(www / item.name))
elif mode == 'gallery':
    (www / 'img').mkdir()
    imgs = sorted((B / 'images').iterdir())
    cells, boxes = [], []
    for i, p in enumerate(imgs):
        shutil.copy(p, www / 'img' / p.name)
        cells.append('<a href="#v%d"><img loading="lazy" src="img/%s"></a>' % (i, p.name))
        boxes.append('<a class="lb" id="v%d" href="#_"><img src="img/%s"></a>' % (i, p.name))
    page = ('<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">'
            '<title>' + name_h + '</title><style>'
            'body{margin:0;background:#0b0b10;color:#fff;font-family:sans-serif}h1{font-size:20px;padding:18px 14px 6px;margin:0}'
            '.g{display:grid;grid-template-columns:repeat(2,1fr);gap:6px;padding:10px}.g img{width:100%;aspect-ratio:1;object-fit:cover;border-radius:12px;display:block}'
            '.lb{display:none;position:fixed;inset:0;background:rgba(0,0,0,.94);align-items:center;justify-content:center;z-index:9}'
            '.lb:target{display:flex}.lb img{max-width:100%;max-height:100%}</style></head><body><h1>' + name_h +
            '</h1><div class="g">' + ''.join(cells) + '</div>' + ''.join(boxes) + '</body></html>')
    (www / 'index.html').write_text(page, 'utf-8')
elif mode in ('url', 'multi'):
    (www / 'index.html').write_text(
        '<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">'
        '<title>' + name_h + '</title><style>html,body{margin:0;background:#000}</style></head><body></body></html>', 'utf-8')
else:
    raise SystemExit('Che do khong ho tro: ' + mode)

PYEXT = Path('/tmp/apkforge-pyext')
def need(mod, pkg):
    try:
        return __import__(mod)
    except ImportError:
        sh('python3 -m pip install --quiet --break-system-packages --target %s %s' % (PYEXT, pkg))
        if str(PYEXT) not in sys.path:
            sys.path.insert(0, str(PYEXT))
        import importlib
        importlib.invalidate_caches()
        return __import__(mod)

# ---------- 1b. Chống sao chép: mã hoá HTML trong APK (giải mã khi chạy) ----------
ENC = None
if mode == 'html' and cfg.get('security', {}).get('anticopy'):
    need('cryptography', 'cryptography')
    from cryptography.hazmat.primitives.ciphers.aead import AESGCM
    import base64, secrets
    key_, iv_ = secrets.token_bytes(32), secrets.token_bytes(12)
    ct_ = AESGCM(key_).encrypt(iv_, (www / 'index.html').read_bytes(), None)
    ENC = {'k': base64.b64encode(key_).decode(), 'iv': base64.b64encode(iv_).decode(), 'ct': base64.b64encode(ct_).decode()}
    (www / 'index.html').write_text('<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head><body></body></html>', 'utf-8')

# ---------- 2. Splash assets ----------
spl = dict(cfg.get('splash', {}))
if spl.get('type') == 'image' and (B / 'splash.png').exists():
    shutil.copy(B / 'splash.png', www / '__apk' / 'splash.png'); spl['image'] = '/__apk/splash.png'
if spl.get('type') == 'video' and (B / 'splash.mp4').exists():
    shutil.copy(B / 'splash.mp4', www / '__apk' / 'splash.mp4'); spl['video'] = '/__apk/splash.mp4'
pub = {
    'appName': cfg['appName'], 'splash': spl, 'security': cfg.get('security', {}),
    'target': cfg['url'] if mode == 'url' else '',
}
ALLOW_HOSTS = []
if mode == 'multi':
    from urllib.parse import urlparse
    ALLOW_HOSTS = ['localhost']
    for x in cfg.get('sites', []):
        h = (urlparse(x.get('url', '')).hostname or '').lower()
        if h and all(c.isalnum() or c in '.-' for c in h) and h not in ALLOW_HOSTS:
            ALLOW_HOSTS.append(h)
if mode == 'multi':
    (www / '__apk' / 'sites').mkdir(parents=True, exist_ok=True)
    sites_pub = []
    for x in cfg.get('sites', []):
        ic = ''
        if x.get('icon') and (B / x['icon']).exists():
            shutil.copy(B / x['icon'], www / '__apk' / x['icon'])
            ic = '/__apk/' + x['icon']
        sites_pub.append({'name': x['name'], 'url': x['url'], 'icon': ic})
    pub['sites'] = sites_pub
    pub['rememberLast'] = bool(cfg.get('rememberLast'))
if ENC:
    pub['enc'] = ENC
(www / '__apk' / 'runtime.js').write_text((Path('.apkforge') / 'runtime.js').read_text('utf-8'), 'utf-8')
(www / '__apk' / 'player.js').write_text((Path('.apkforge') / 'player.js').read_text('utf-8'), 'utf-8')
# ---------- Chặn quảng cáo: gộp 3 danh sách tên miền (quảng cáo, mã độc, cờ bạc) ----------
ADB_SOURCES = [
    # General advertising / tracking domains (hosts format)
    ('hosts', 'https://raw.githubusercontent.com/StevenBlack/hosts/master/hosts'),
    # Vietnamese ad domains
    ('hosts', 'https://raw.githubusercontent.com/bigdargon/hostsVN/master/hosts'),
    # Android-focused adware / tracking domains
    ('hosts', 'https://raw.githubusercontent.com/AdAway/adaway.github.io/master/hosts.txt'),
    # Additional ad-server domains
    ('hosts', 'https://pgl.yoyo.org/adservers/serverlist.php?hostformat=hosts&mimetype=plaintext&useip=0.0.0.0'),
]
ADB_SKIP = {'localhost', 'localhost.localdomain', 'local', 'broadcasthost', '0.0.0.0', 'ip6-localhost', 'ip6-loopback', 'ip6-localnet', 'ip6-mcastprefix', 'ip6-allnodes', 'ip6-allrouters', 'ip6-allhosts'}
ADB_FALLBACK = ['doubleclick.net', 'googlesyndication.com', 'googleadservices.com', 'popads.net', 'popcash.net', 'propellerads.com', 'exoclick.com', 'juicyads.com', 'hilltopads.net', 'clickadu.com', 'trafficjunky.net', 'adcash.com']
def adblock_hosts():
    import urllib.request
    hosts = set()
    for kind, url in ADB_SOURCES:
        try:
            req = urllib.request.Request(url, headers={'User-Agent': 'apkforge'})
            with urllib.request.urlopen(req, timeout=120) as r:
                text = r.read().decode('utf-8', 'ignore')
            before = len(hosts)
            for raw in text.splitlines():
                line = raw.split('#', 1)[0].strip().lower()
                if not line:
                    continue
                if kind == 'hosts':
                    t = line.split()
                    if len(t) < 2 or t[0] not in ('0.0.0.0', '127.0.0.1'):
                        continue
                    d = t[1]
                else:
                    d = line[2:] if line.startswith('*.') else line
                if '.' in d and ' ' not in d and d not in ADB_SKIP:
                    hosts.add(d)
            print('Chặn quảng cáo: +%d tên miền từ %s' % (len(hosts) - before, url.split('/')[4]), flush=True)
        except Exception as e:
            print('WARN: khong tai duoc', url, e, flush=True)
    if not hosts:
        hosts.update(ADB_FALLBACK)
    return sorted(hosts, key=lambda d: d.encode('utf-8'))
(www / '__apk' / 'adblock.txt').write_text('\n'.join(adblock_hosts()) + '\n', 'utf-8')
inj = ('<script>window.__APK_CFG=' + json.dumps(pub).replace('</', '<\\/') + ';' + SCRIPT_CLOSE +
       '<script src="/__apk/runtime.js" charset="utf-8">' + SCRIPT_CLOSE)
for p in www.rglob('*.htm*'):
    t = p.read_text('utf-8', errors='ignore')
    m = re.search(r'<head[^>]*>', t, re.I)
    t = t[:m.end()] + inj + t[m.end():] if m else inj + t
    p.write_text(t, 'utf-8')

# ---------- 3. Capacitor ----------
min_sdk = max(23, int(cfg.get('minSdk', 24)))
(W / 'package.json').write_text(json.dumps({'name': 'apkforge-app', 'version': '1.0.0', 'private': True}))
capcfg = {'appId': cfg['package'], 'appName': cfg['appName'], 'webDir': 'www',
          'server': {'androidScheme': 'https'}}
if cfg.get('links') == 'app' or mode in ('url', 'multi'):
    capcfg['server']['allowNavigation'] = ['*']
(W / 'capacitor.config.json').write_text(json.dumps(capcfg, ensure_ascii=False))
sh('npm install --no-audit --no-fund @capacitor/core@7 @capacitor/cli@7 @capacitor/android@7', cwd=W)
sh('npx cap add android', cwd=W)
A = W / 'android'

# ---------- 4a. Khóa ký cố định theo gói (để bản sau cài đè được lên bản trước) ----------
KS_PASS = 'apkforge'
KS_NAME = re.sub(r'[^A-Za-z0-9._-]', '_', cfg['package']) + '.jks'
KS = (Path('.apkforge') / 'keys' / KS_NAME).resolve()
if not KS.exists():
    KS.parent.mkdir(parents=True, exist_ok=True)
    sh('keytool -genkeypair -keystore "%s" -storepass %s -keypass %s -alias apkforge -keyalg RSA -keysize 2048 -validity 10000 -dname "CN=APK Forge"' % (KS, KS_PASS, KS_PASS))
    print('Tạo khóa ký mới:', KS_NAME, flush=True)
else:
    print('Dùng lại khóa ký cũ:', KS_NAME, flush=True)
SIGN_BLOCK = "signingConfigs {\n        debug {\n            storeFile file('%s')\n            storePassword '%s'\n            keyAlias 'apkforge'\n            keyPassword '%s'\n        }\n    }" % (KS, KS_PASS, KS_PASS)

# ---------- 4. Gradle ----------
vg = A / 'variables.gradle'
vg.write_text(re.sub(r'minSdkVersion\s*=\s*\d+', 'minSdkVersion = %d' % min_sdk, vg.read_text()))
bg = A / 'app' / 'build.gradle'
t = bg.read_text()
t = re.sub(r'versionCode\s+\d+', 'versionCode %d' % int(cfg.get('versionCode', 1)), t)
t = re.sub(r'versionName\s+"[^"]*"', 'versionName "%s"' % cfg.get('version', '1.0.0'), t)
t = re.sub(r'\bandroid\s*\{', lambda m: m.group(0) + '\n    ' + SIGN_BLOCK, t, count=1)
t += "\ndependencies {\n    implementation 'androidx.webkit:webkit:1.12.1'\n}\n"
bg.write_text(t)

# ---------- 5. Manifest ----------
P = {
 'camera': ['CAMERA'], 'mic': ['RECORD_AUDIO', 'MODIFY_AUDIO_SETTINGS'],
 'gps': ['ACCESS_FINE_LOCATION', 'ACCESS_COARSE_LOCATION'], 'location': ['ACCESS_COARSE_LOCATION'],
 'notif': ['POST_NOTIFICATIONS'], 'reminder': ['POST_NOTIFICATIONS', 'RECEIVE_BOOT_COMPLETED', 'VIBRATE'],
 'alarm': ['SCHEDULE_EXACT_ALARM', 'USE_EXACT_ALARM'], 'storage': ['READ_EXTERNAL_STORAGE', 'READ_MEDIA_IMAGES', 'READ_MEDIA_VIDEO', 'READ_MEDIA_AUDIO', 'READ_MEDIA_VISUAL_USER_SELECTED'],
 'vibrate': ['VIBRATE'], 'biometric': ['USE_BIOMETRIC'], 'calendar': ['READ_CALENDAR', 'WRITE_CALENDAR'],
 'phone': ['CALL_PHONE', 'READ_PHONE_STATE'], 'contacts': ['READ_CONTACTS'], 'contactsW': ['WRITE_CONTACTS'],
 'sms': ['READ_SMS', 'SEND_SMS', 'RECEIVE_SMS'], 'calllog': ['READ_CALL_LOG'],
 'bgKeep': ['FOREGROUND_SERVICE'], 'bgLoc': ['ACCESS_BACKGROUND_LOCATION', 'ACCESS_FINE_LOCATION', 'FOREGROUND_SERVICE_LOCATION'],
 'geofence': ['ACCESS_BACKGROUND_LOCATION', 'ACCESS_FINE_LOCATION'], 'boot': ['RECEIVE_BOOT_COMPLETED'],
 'battery': ['REQUEST_IGNORE_BATTERY_OPTIMIZATIONS'],
}
SVC = {'special': 'FOREGROUND_SERVICE_SPECIAL_USE', 'location': 'FOREGROUND_SERVICE_LOCATION', 'media': 'FOREGROUND_SERVICE_MEDIA_PLAYBACK',
       'sync': 'FOREGROUND_SERVICE_DATA_SYNC', 'camera': 'FOREGROUND_SERVICE_CAMERA', 'mic': 'FOREGROUND_SERVICE_MICROPHONE'}
perms = []
for k in cfg.get('permissions', []):
    perms += P.get(k, [])
if 'bgKeep' in cfg.get('permissions', []):
    perms.append(SVC.get(cfg.get('background', {}).get('serviceType', 'special'), 'FOREGROUND_SERVICE_SPECIAL_USE'))
seen, lines = set(), []
for p in perms:
    if p not in seen:
        seen.add(p)
        lines.append('    <uses-permission android:name="android.permission.%s" />\n' % p)
if 'camera' in cfg.get('permissions', []):
    lines.append('    <uses-feature android:name="android.hardware.camera" android:required="false" />\n')
lines.append('    <uses-permission android:name="android.permission.WRITE_EXTERNAL_STORAGE" android:maxSdkVersion="28" />\n')
mf = A / 'app' / 'src' / 'main' / 'AndroidManifest.xml'
s = mf.read_text()
for _p in ('INTERNET', 'ACCESS_NETWORK_STATE'):
    if 'android.permission.' + _p + '"' not in s:
        lines.append('    <uses-permission android:name="android.permission.%s" />\n' % _p)
s = s.replace('</manifest>', ''.join(lines) + '</manifest>')
ori = {'portrait': 'portrait', 'landscape': 'landscape', 'auto': 'unspecified'}.get(cfg.get('orientation', 'auto'), 'unspecified')
m_act = re.search(r'<activity\b[^>]*>', s)
tag_act = m_act.group(0)
if 'android:configChanges="' in tag_act:
    tag2 = re.sub(r'android:configChanges="([^"]*)"',
                  lambda x: 'android:configChanges="%s"' % '|'.join(sorted(set(x.group(1).split('|')) | set(['orientation', 'screenSize', 'smallestScreenSize', 'screenLayout']))),
                  tag_act, 1)
else:
    tag2 = tag_act.replace('<activity', '<activity android:configChanges="orientation|screenSize|smallestScreenSize|screenLayout"', 1)
if 'android:resizeableActivity="' not in tag2:
    tag2 = tag2.replace('<activity', '<activity android:resizeableActivity="true"', 1)
tag2 = tag2.replace('<activity', '<activity android:screenOrientation="%s" android:supportsPictureInPicture="true"' % ori, 1)
s = s.replace(tag_act, tag2, 1)
mf.write_text(s)

# ---------- 6. Fullscreen ----------
if not cfg.get('topbar', True):
    sf = A / 'app' / 'src' / 'main' / 'res' / 'values' / 'styles.xml'
    t = sf.read_text()
    t2 = re.sub(r'(<style name="AppTheme\.NoActionBar"[^>]*>)', r'\1\n        <item name="android:windowFullscreen">true</item>', t, count=1)
    if t2 == t:
        print('WARN: khong tim thay style AppTheme.NoActionBar')
    sf.write_text(t2)

# ---------- 6b. Màn hình chờ hệ thống: thay logo mặc định (splash.png) của Capacitor ----------
spl0 = cfg.get('splash', {})
if spl0.get('on'):
    need('PIL', 'pillow')
    from PIL import Image, ImageOps

    def _splash_png(w, h):
        if spl0.get('type') == 'image' and (B / 'splash.png').exists():
            im = ImageOps.fit(Image.open(B / 'splash.png').convert('RGB'), (w, h), Image.LANCZOS)
        else:
            im = Image.new('RGB', (w, h), spl0.get('light') or '#1b1d2a')
        return im

    RES = A / 'app' / 'src' / 'main' / 'res'
    for p in RES.glob('drawable*/splash.png'):
        land = 'land' in p.parent.name
        _splash_png(*((1920, 1080) if land else (1080, 1920))).save(p)

# ---------- 6c. Quyền, thông báo, chạy nền (MainActivity + dịch vụ chạy nền) ----------
RT = {'CAMERA', 'RECORD_AUDIO', 'ACCESS_FINE_LOCATION', 'ACCESS_COARSE_LOCATION', 'POST_NOTIFICATIONS', 'READ_EXTERNAL_STORAGE', 'READ_MEDIA_IMAGES', 'READ_MEDIA_VIDEO', 'READ_MEDIA_AUDIO', 'READ_MEDIA_VISUAL_USER_SELECTED', 'READ_CALENDAR', 'WRITE_CALENDAR', 'CALL_PHONE', 'READ_PHONE_STATE', 'READ_CONTACTS', 'WRITE_CONTACTS', 'READ_SMS', 'SEND_SMS', 'RECEIVE_SMS', 'READ_CALL_LOG'}
DECL = {p for k in cfg.get('permissions', []) for p in P.get(k, [])}
rt = sorted(DECL & RT)
NOTIF = 'POST_NOTIFICATIONS' in DECL
BATTERY = 'REQUEST_IGNORE_BATTERY_OPTIMIZATIONS' in DECL
BG = 'bgKeep' in cfg.get('permissions', [])
BGLOC = 'ACCESS_BACKGROUND_LOCATION' in DECL
EXACT = 'SCHEDULE_EXACT_ALARM' in DECL
JAVA_MAIN = r'''package {PKG};

import android.app.AlarmManager;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.content.ComponentName;
import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.PowerManager;
import android.provider.Settings;
import android.webkit.JavascriptInterface;
import android.webkit.WebView;
import com.getcapacitor.BridgeActivity;
import androidx.activity.OnBackPressedCallback;

public class MainActivity extends BridgeActivity {
    static final String CH = "apk_main";
    static final boolean BG = {BG};
    static final boolean BGLOC = {BGLOC};
    static final boolean EXACT = {EXACT};
    static final boolean NOTIF = {NOTIF};
    static final boolean BATTERY = {BATTERY};
    static final String[] RT = new String[]{ {RT} };
    static final String MCH = "apk_media";
    static final int MEDIA_ID = 4242;
    static final String MACT = "apk.media.ACTION";
    android.media.session.MediaSession mSession;
    android.content.BroadcastReceiver mRecv;
    boolean mShown = false;
    // WebView file input -> Android system photo/video picker.
    private static final int FILE_CHOOSER_REQUEST = 4101;
    private android.webkit.ValueCallback<android.net.Uri[]> mFilePathCallback;

    @Override
    protected void onCreate(Bundle b) {
        super.onCreate(b);
        getBridge().getWebView().addJavascriptInterface(new NativeBridge(), "ApkNative");
        // Chặn quảng cáo: đọc trạng thái đã bật (nút chỉ hiện một lần), nạp danh sách tên miền ở nền
        mAdblock = getSharedPreferences(ADB_PREFS, Context.MODE_PRIVATE).getBoolean(ADB_KEY, true);
        loadAdHosts(); // Nạp bộ lọc đã đóng gói trước khi WebView bắt đầu tải trang.
        installPlayerScript();
        new Thread(new Runnable() { public void run() { refreshAdHosts(); } }).start();
        // Nút Quay lại: trang tự đóng màn hình con nếu có (window.__apkBack() trả về true),
        // còn không thì lùi trong lịch sử WebView, và chỉ thoát app khi đã hết lịch sử
        getOnBackPressedDispatcher().addCallback(this, new OnBackPressedCallback(true) {
            @Override
            public void handleOnBackPressed() {
                if (mCustomView != null) { hideCustomView(); return; }
                final WebView wv = getBridge().getWebView();
                wv.evaluateJavascript("(function(){try{return window.__apkBack&&window.__apkBack()===true?1:0}catch(e){return 0}})()", value -> {
                    if ("1".equals(value)) return;
                    if (wv.canGoBack()) { wv.goBack(); return; }
                    setEnabled(false);
                    getOnBackPressedDispatcher().onBackPressed();
                });
            }
        });
        android.webkit.WebView wv = getBridge().getWebView();
        if (Build.VERSION.SDK_INT >= 26) {
            wv.setWebViewClient(new ApkWebClient(wv.getWebViewClient()));
        }
        // Tải tệp như trình duyệt: mọi phản hồi tải về (link http/https) đi qua startDownload.
        wv.setDownloadListener(new android.webkit.DownloadListener() {
            @Override public void onDownloadStart(String url, String userAgent, String contentDisposition, String mimetype, long contentLength) {
                startDownload(url, android.webkit.URLUtil.guessFileName(url, contentDisposition, mimetype), userAgent, mimetype);
            }
        });
        // Hỗ trợ <input type="file"> trong HTML. Android sẽ hiển thị bộ chọn
        // ảnh/video/tệp của hệ thống; ứng dụng chỉ nhận URI mà người dùng chọn.
        // Client của WebView: giữ client gốc của Capacitor (quyền camera/micro/vị trí cho trang web),
        // và thêm chọn tệp + toàn màn hình video. WebView chỉ bật nút toàn màn hình khi có onShowCustomView.
        wv.setWebChromeClient(new ApkChromeClient(Build.VERSION.SDK_INT >= 26 ? wv.getWebChromeClient() : null));
        // Xin quyền thông báo ngay khi mở app (Android 13+)
        if (NOTIF && Build.VERSION.SDK_INT >= 33
                && checkSelfPermission("android.permission.POST_NOTIFICATIONS") != PackageManager.PERMISSION_GRANTED) {
            requestPermissions(new String[]{"android.permission.POST_NOTIFICATIONS"}, 103);
        }
    }

    // Client của WebView: bọc client gốc của Capacitor, thêm chọn tệp và toàn màn hình video.
    class ApkChromeClient extends android.webkit.WebChromeClient {
        final android.webkit.WebChromeClient p;
        ApkChromeClient(android.webkit.WebChromeClient p) { this.p = p; }

        @Override
        public boolean onShowFileChooser(android.webkit.WebView view,
                android.webkit.ValueCallback<android.net.Uri[]> callback,
                android.webkit.WebChromeClient.FileChooserParams params) {
            if (mFilePathCallback != null) mFilePathCallback.onReceiveValue(null);
            mFilePathCallback = callback;
            try {
                android.content.Intent intent = params.createIntent();
                startActivityForResult(intent, FILE_CHOOSER_REQUEST);
                return true;
            } catch (Exception ex) {
                mFilePathCallback = null;
                callback.onReceiveValue(null);
                toastOnUi("Không mở được thư viện: " + ex.getMessage());
                return false;
            }
        }

        @Override
        public void onShowCustomView(android.view.View view, android.webkit.WebChromeClient.CustomViewCallback cb) {
            showCustomView(view, cb);
        }

        @Override
        public void onHideCustomView() {
            hideCustomView();
        }

        @Override
        public void onPermissionRequest(android.webkit.PermissionRequest request) {
            if (p != null) p.onPermissionRequest(request); else super.onPermissionRequest(request);
        }

        @Override
        public void onPermissionRequestCanceled(android.webkit.PermissionRequest request) {
            if (p != null) p.onPermissionRequestCanceled(request); else super.onPermissionRequestCanceled(request);
        }

        @Override
        public void onGeolocationPermissionsShowPrompt(String origin, android.webkit.GeolocationPermissions.Callback cb) {
            if (p != null) p.onGeolocationPermissionsShowPrompt(origin, cb); else super.onGeolocationPermissionsShowPrompt(origin, cb);
        }

        @Override
        public boolean onConsoleMessage(android.webkit.ConsoleMessage m) {
            return p != null ? p.onConsoleMessage(m) : super.onConsoleMessage(m);
        }
    }

    static boolean applies(String p) {
        int sdk = Build.VERSION.SDK_INT;
        if (p.endsWith("POST_NOTIFICATIONS")) return sdk >= 33;
        if (p.equals("android.permission.READ_MEDIA_VISUAL_USER_SELECTED")) return sdk >= 34;
        if (p.contains("READ_MEDIA_")) return sdk >= 33;
        if (p.endsWith("READ_EXTERNAL_STORAGE")) return sdk < 33;
        return true;
    }

    // Xin tất cả quyền runtime còn thiếu. Trả về true nếu có hộp thoại được mở.
    boolean askRuntime() {
        java.util.ArrayList<String> need = new java.util.ArrayList<String>();
        for (String p : RT) {
            if (applies(p) && checkSelfPermission(p) != PackageManager.PERMISSION_GRANTED) need.add(p);
        }
        if (need.isEmpty()) return false;
        requestPermissions(need.toArray(new String[0]), 101);
        return true;
    }

    // Quyền phải xin riêng: vị trí khi chạy nền (Android 11+)
    void askSpecial() {
        if (BGLOC && Build.VERSION.SDK_INT >= 29
                && checkSelfPermission("android.permission.ACCESS_FINE_LOCATION") == PackageManager.PERMISSION_GRANTED
                && checkSelfPermission("android.permission.ACCESS_BACKGROUND_LOCATION") != PackageManager.PERMISSION_GRANTED) {
            requestPermissions(new String[]{"android.permission.ACCESS_BACKGROUND_LOCATION"}, 102);
            return;
        }
        askExact();
    }

    // Báo thức chính xác (Android 12+): phải mở màn hình cài đặt
    void askExact() {
        if (EXACT && Build.VERSION.SDK_INT >= 31) {
            AlarmManager am = (AlarmManager) getSystemService(Context.ALARM_SERVICE);
            if (!am.canScheduleExactAlarms()) openIntent(new Intent(Settings.ACTION_REQUEST_SCHEDULE_EXACT_ALARM, Uri.parse("package:" + getPackageName())));
        }
    }

    void askAll() {
        if (!askRuntime()) askSpecial();
    }

    @Override
    protected void onActivityResult(int requestCode, int resultCode, android.content.Intent data) {
        super.onActivityResult(requestCode, resultCode, data);
        if (requestCode == FILE_CHOOSER_REQUEST) {
            if (mFilePathCallback == null) return;
            android.net.Uri[] results = null;
            if (resultCode == RESULT_OK && data != null) {
                android.content.ClipData clip = data.getClipData();
                if (clip != null && clip.getItemCount() > 0) {
                    results = new android.net.Uri[clip.getItemCount()];
                    for (int i = 0; i < clip.getItemCount(); i++) results[i] = clip.getItemAt(i).getUri();
                } else if (data.getData() != null) {
                    results = new android.net.Uri[]{data.getData()};
                }
            }
            mFilePathCallback.onReceiveValue(results);
            mFilePathCallback = null;
        }
    }

    @Override
    public void onRequestPermissionsResult(int requestCode, String[] permissions, int[] grantResults) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults);
        if (requestCode == 101) askSpecial();
        else if (requestCode == 102) askExact();
        else if (requestCode == 103) notifResult(notifOk());
    }

    // Thông báo đã bật và được cấp quyền chưa
    boolean notifOk() {
        if (Build.VERSION.SDK_INT >= 33 && checkSelfPermission("android.permission.POST_NOTIFICATIONS") != PackageManager.PERMISSION_GRANTED) return false;
        if (Build.VERSION.SDK_INT >= 24 && !((NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE)).areNotificationsEnabled()) return false;
        return true;
    }

    // Báo kết quả xin quyền thông báo về trang web (Notification.requestPermission)
    void notifResult(final boolean ok) {
        runOnUiThread(new Runnable() { public void run() {
            getBridge().getWebView().evaluateJavascript("if(window.__apkNotifWait)window.__apkNotifWait(" + ok + ")", null);
        } });
    }

    void toastOnUi(final String msg) {
        runOnUiThread(new Runnable() { public void run() {
            android.widget.Toast.makeText(MainActivity.this, msg, android.widget.Toast.LENGTH_LONG).show();
        } });
    }

    // ----- Thông báo phát media (có nút trước / phát / tiếp / đóng) -----
    void ensureMedia() {
        if (mSession != null) return;
        mSession = new android.media.session.MediaSession(this, "apk_media");
        mSession.setCallback(new android.media.session.MediaSession.Callback() {
            @Override public void onPlay() { mediaAct("play"); }
            @Override public void onPause() { mediaAct("pause"); }
            @Override public void onSkipToNext() { mediaAct("next"); }
            @Override public void onSkipToPrevious() { mediaAct("prev"); }
            @Override public void onStop() { mediaAct("stop"); }
        });
        mRecv = new android.content.BroadcastReceiver() {
            @Override public void onReceive(Context c, Intent i) {
                String a = i.getStringExtra("act");
                if (a != null) mediaAct(a);
            }
        };
        android.content.IntentFilter f = new android.content.IntentFilter(MACT);
        if (Build.VERSION.SDK_INT >= 33) registerReceiver(mRecv, f, Context.RECEIVER_NOT_EXPORTED);
        else registerReceiver(mRecv, f);
    }

    // Chuyển lệnh điều khiển (nút thông báo, tai nghe, màn hình khóa) sang trang web
    void mediaAct(final String a) {
        if (!java.util.Arrays.asList("play", "pause", "toggle", "prev", "next", "stop").contains(a)) return;
        runOnUiThread(new Runnable() { public void run() {
            if (a.equals("stop")) hideMediaNotif();
            getBridge().getWebView().evaluateJavascript("if(window.__apkMedia)window.__apkMedia('" + a + "')", null);
        } });
    }

    // Trạng thái thông báo media hiện tại
    String mTitle = "", mSub = "", mArtUrl = "";
    boolean mPlaying = false, mHasPrev = false, mHasNext = false;
    android.graphics.Bitmap mArt;

    void updateMedia(String title, String sub, boolean playing, boolean hasPrev, boolean hasNext, String art) {
        mTitle = title == null ? "" : title;
        mSub = sub == null ? "" : sub;
        mPlaying = playing;
        mHasPrev = hasPrev;
        mHasNext = hasNext;
        String a = art == null ? "" : art;
        if (!a.equals(mArtUrl)) {
            mArtUrl = a;
            mArt = null;
            if (!a.isEmpty()) fetchArt(a, getBridge().getWebView().getUrl());
        }
        renderMedia();
    }

    void renderMedia() {
        ensureMedia();
        android.media.MediaMetadata.Builder mb = new android.media.MediaMetadata.Builder()
            .putString(android.media.MediaMetadata.METADATA_KEY_TITLE, mTitle)
            .putString(android.media.MediaMetadata.METADATA_KEY_ARTIST, mSub);
        if (mArt != null) {
            mb.putBitmap(android.media.MediaMetadata.METADATA_KEY_ALBUM_ART, mArt);
            mb.putBitmap(android.media.MediaMetadata.METADATA_KEY_ART, mArt);
        }
        mSession.setMetadata(mb.build());
        long acts = android.media.session.PlaybackState.ACTION_PLAY | android.media.session.PlaybackState.ACTION_PAUSE
            | android.media.session.PlaybackState.ACTION_PLAY_PAUSE | android.media.session.PlaybackState.ACTION_STOP
            | (mHasPrev ? android.media.session.PlaybackState.ACTION_SKIP_TO_PREVIOUS : 0L)
            | (mHasNext ? android.media.session.PlaybackState.ACTION_SKIP_TO_NEXT : 0L);
        mSession.setPlaybackState(new android.media.session.PlaybackState.Builder()
            .setActions(acts)
            .setState(mPlaying ? android.media.session.PlaybackState.STATE_PLAYING : android.media.session.PlaybackState.STATE_PAUSED,
                      android.media.session.PlaybackState.PLAYBACK_POSITION_UNKNOWN, mPlaying ? 1f : 0f)
            .build());
        mSession.setActive(true);

        NotificationManager nm = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
        Notification.Builder nb;
        if (Build.VERSION.SDK_INT >= 26) {
            nm.createNotificationChannel(new NotificationChannel(MCH, "Phát media", NotificationManager.IMPORTANCE_DEFAULT));
            nb = new Notification.Builder(this, MCH);
            nb.setOnlyAlertOnce(true);
        } else {
            nb = new Notification.Builder(this);
        }
        int flags = android.app.PendingIntent.FLAG_UPDATE_CURRENT | android.app.PendingIntent.FLAG_IMMUTABLE;
        Intent li = getPackageManager().getLaunchIntentForPackage(getPackageName());
        if (li != null) nb.setContentIntent(android.app.PendingIntent.getActivity(this, 0, li, flags));
        nb.setSmallIcon(android.R.drawable.ic_media_play)
          .setContentTitle(mTitle)
          .setContentText(mSub)
          .setVisibility(Notification.VISIBILITY_PUBLIC)
          .setOngoing(mPlaying)
          .setStyle(new Notification.MediaStyle().setMediaSession(mSession.getSessionToken()).setShowActionsInCompactView(0, 1, 2));
        if (mArt != null) nb.setLargeIcon(mArt);
        nb.addAction(mediaAction(mHasPrev ? android.R.drawable.ic_media_previous : android.R.drawable.ic_media_rew, mHasPrev ? "Trước" : "Lùi 10s", "prev", 1));
        nb.addAction(mediaAction(mPlaying ? android.R.drawable.ic_media_pause : android.R.drawable.ic_media_play, mPlaying ? "Tạm dừng" : "Phát", "toggle", 2));
        nb.addAction(mediaAction(mHasNext ? android.R.drawable.ic_media_next : android.R.drawable.ic_media_ff, mHasNext ? "Tiếp" : "Tới 10s", "next", 3));
        nb.addAction(mediaAction(android.R.drawable.ic_menu_close_clear_cancel, "Đóng", "stop", 4));
        Notification built = nb.build();
        KeepService.sLast = built;
        nm.notify(MEDIA_ID, built);
        mShown = true;
    }

    // Tải ảnh bìa bằng mã gốc (không bị giới hạn CORS như trang web); có Referer để qua chống hotlink
    void fetchArt(final String url, final String ref) {
        new Thread(new Runnable() { public void run() {
            android.graphics.Bitmap bmp = null;
            try {
                byte[] data;
                if (url.startsWith("data:")) {
                    data = android.util.Base64.decode(url.substring(url.indexOf(',') + 1), android.util.Base64.DEFAULT);
                } else {
                    java.net.HttpURLConnection c = (java.net.HttpURLConnection) new java.net.URL(url).openConnection();
                    c.setConnectTimeout(8000);
                    c.setReadTimeout(8000);
                    c.setRequestProperty("User-Agent", "Mozilla/5.0 (Linux; Android 13) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Mobile Safari/537.36");
                    if (ref != null && !ref.isEmpty()) c.setRequestProperty("Referer", ref);
                    java.io.InputStream in = c.getInputStream();
                    java.io.ByteArrayOutputStream bo = new java.io.ByteArrayOutputStream();
                    byte[] buf = new byte[8192];
                    int n;
                    while ((n = in.read(buf)) != -1) bo.write(buf, 0, n);
                    in.close();
                    c.disconnect();
                    data = bo.toByteArray();
                }
                bmp = decodeArt(data);
            } catch (Exception e) {
                bmp = null;
            }
            final android.graphics.Bitmap res = bmp;
            runOnUiThread(new Runnable() { public void run() {
                if (!url.equals(mArtUrl)) return;   // đã chuyển sang video khác
                mArt = res;
                if (mShown && res != null) renderMedia();
            } });
        } }).start();
    }

    // Giảm kích thước để không vượt giới hạn dữ liệu khi gửi sang hệ thống (tối đa 256px)
    static android.graphics.Bitmap decodeArt(byte[] b) {
        android.graphics.BitmapFactory.Options o = new android.graphics.BitmapFactory.Options();
        o.inJustDecodeBounds = true;
        android.graphics.BitmapFactory.decodeByteArray(b, 0, b.length, o);
        int s = 1;
        while (o.outWidth / s > 256 || o.outHeight / s > 256) s *= 2;
        o.inJustDecodeBounds = false;
        o.inSampleSize = s;
        return android.graphics.BitmapFactory.decodeByteArray(b, 0, b.length, o);
    }

    Notification.Action mediaAction(int icon, String label, String act, int code) {
        Intent i = new Intent(MACT).setPackage(getPackageName()).putExtra("act", act);
        int flags = android.app.PendingIntent.FLAG_UPDATE_CURRENT | android.app.PendingIntent.FLAG_IMMUTABLE;
        android.app.PendingIntent pi = android.app.PendingIntent.getBroadcast(this, code, i, flags);
        return new Notification.Action.Builder(android.graphics.drawable.Icon.createWithResource(this, icon), label, pi).build();
    }

    void hideMediaNotif() {
        if (KeepService.sInst != null) KeepService.sInst.stopSelf();
        ((NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE)).cancel(MEDIA_ID);
        if (mSession != null) mSession.setActive(false);
        mShown = false;
    }

    // ---------- Chặn quảng cáo ----------
    static final String ADB_PREFS = "apk_adblock";
    static final String ADB_KEY = "on";
    // Khớp một phần tên miền: thương hiệu cờ bạc hay chạy banner. Thêm tên mới ở đây nếu gặp.
    static final String[] ADB_GAMBLE_KEYS = {
        "hdbet", "hobet", "bom88", "bu88", "go88", "789bet", "8xbet", "fb88", "i9.top", "3bet"
    };
    // Danh sách dự phòng native: khai báo riêng trong MainActivity.java.
    // ADB_FALLBACK ở phần Python chỉ dùng để tạo file hosts, không tự xuất hiện trong Java.
    static final String[] ADB_FALLBACK = {
        "doubleclick.net",
        "googlesyndication.com",
        "googleadservices.com",
        "popads.net",
        "popcash.net",
        "propellerads.com",
        "exoclick.com",
        "juicyads.com",
        "hilltopads.net",
        "clickadu.com",
        "trafficjunky.net",
        "adcash.com"
    };
    volatile boolean mAdblock = false;
    volatile AdStore mAdStore = null;

    // Nạp đồng thời danh sách đã lưu và danh sách đóng gói trong APK.
    // Danh sách đóng gói có hiệu lực ngay; bản tải mới chỉ bổ sung sau khi hoàn tất.
    void loadAdHosts() {
        try {
            long[] saved = AdUpdater.loadSaved(getFilesDir());
            long[] bundled = null;
            try (java.io.InputStream in = getAssets().open("public/__apk/adblock.txt")) {
                bundled = AdUpdater.parse(in, 0);
            } catch (Exception ignored) { }
            long[] fallback = new long[ADB_FALLBACK.length];
            for (int i = 0; i < ADB_FALLBACK.length; i++) fallback[i] = AdStore.hash(ADB_FALLBACK[i]);
            java.util.ArrayList<long[]> parts = new java.util.ArrayList<>();
            if (saved != null && saved.length > 0) parts.add(saved);
            if (bundled != null && bundled.length > 0) parts.add(bundled);
            if (fallback.length > 0) parts.add(fallback);
            if (!parts.isEmpty()) mAdStore = new AdStore(AdUpdater.merge(parts.toArray(new long[parts.size()][])));
        } catch (Exception e) {
            // Giữ app hoạt động bình thường nếu tệp danh sách bị lỗi.
        }
    }

    // Tải lại danh sách mỗi lần mở app: chỉ khi đang bật chặn và có Wi-Fi
    void refreshAdHosts() {
        try {
            if (!mAdblock) return;
            long[] a = AdUpdater.refresh(getFilesDir(), isWifi(), AdUpdater.URLS);
            if (a != null) loadAdHosts(); // Hợp nhất nguồn vừa cập nhật với danh sách đã đóng gói.
        } catch (Throwable t) {
            // lỗi thì giữ danh sách đang dùng
        }
    }

    boolean isWifi() {
        try {
            android.net.ConnectivityManager cm = (android.net.ConnectivityManager) getSystemService(Context.CONNECTIVITY_SERVICE);
            android.net.NetworkCapabilities c = cm.getNetworkCapabilities(cm.getActiveNetwork());
            return c != null && (c.hasTransport(android.net.NetworkCapabilities.TRANSPORT_WIFI)
                || c.hasTransport(android.net.NetworkCapabilities.TRANSPORT_ETHERNET));
        } catch (Exception e) {
            return false;
        }
    }

    // Tên miền (hoặc tên miền cha của nó) có nằm trong danh sách chặn không
    boolean isAdHost(String host) {
        if (!mAdblock || host == null || host.isEmpty()) return false;
        AdStore st = mAdStore;
        String h = host.toLowerCase(java.util.Locale.ROOT);
        for (String k : ADB_GAMBLE_KEYS) if (h.contains(k)) return true; // tên miền cờ bạc: khớp một phần tên
        while (true) {
            // Fallback nhỏ hoạt động kể cả khi danh sách lớn chưa nạp xong.
            for (String d : ADB_FALLBACK) if (d.equals(h)) return true;
            if (st != null && st.has(h)) return true;
            int dot = h.indexOf('.');
            if (dot < 0) return false;
            h = h.substring(dot + 1);
        }
    }

    // Kho tên miền: mảng số băm 64-bit đã sắp xếp, tìm bằng nhị phân (khoảng 840.000 tên miền tốn khoảng 7 MB)
    static final class AdStore {
        private final long[] h;

        AdStore(long[] sorted) { this.h = sorted; }

        boolean has(String d) {
            long k = hash(d);
            int lo = 0, hi = h.length - 1;
            while (lo <= hi) {
                int mid = (lo + hi) >>> 1;
                if (h[mid] < k) lo = mid + 1;
                else if (h[mid] > k) hi = mid - 1;
                else return true;
            }
            return false;
        }

        // FNV-1a 64 bit trên byte UTF-8 của tên miền (đã viết thường)
        static long hash(String d) {
            long x = 0xcbf29ce484222325L;
            byte[] b = d.getBytes(java.nio.charset.StandardCharsets.UTF_8);
            for (byte c : b) { x ^= (c & 0xff); x *= 0x100000001b3L; }
            return x;
        }
    }

    // Đọc, lưu và tải lại các nguồn danh sách. Không dùng API Android nên có thể kiểm tra riêng
    static final class AdUpdater {
        static final String[] URLS = {
            "https://raw.githubusercontent.com/StevenBlack/hosts/master/hosts",
            "https://raw.githubusercontent.com/bigdargon/hostsVN/master/hosts",
            "https://raw.githubusercontent.com/AdAway/adaway.github.io/master/hosts.txt",
            "https://pgl.yoyo.org/adservers/serverlist.php?hostformat=hosts&mimetype=plaintext&useip=0.0.0.0"
        };
        static final int[] KINDS = {1, 1, 1, 1}; // Tất cả nguồn dùng hosts format
        static final long GAP_MS = 6L * 60 * 60 * 1000; // Cập nhật nền tối đa mỗi 6 giờ
        static final int MIN_SRC = 100, MIN_TOTAL = 10000;

        static boolean skip(String d) {
            return d.equals("localhost") || d.equals("localhost.localdomain") || d.equals("local")
                || d.equals("broadcasthost") || d.equals("0.0.0.0") || d.startsWith("ip6-");
        }

        // kind 0: mỗi dòng một tên miền; 1: dạng hosts; 2: dạng wildcard
        static String domainOf(String raw, int kind) {
            int c = raw.indexOf('#');
            String line = (c >= 0 ? raw.substring(0, c) : raw).trim().toLowerCase(java.util.Locale.ROOT);
            if (line.isEmpty()) return null;
            String d;
            if (kind == 1) {
                String[] t = line.split("\\s+");
                if (t.length < 2 || !(t[0].equals("0.0.0.0") || t[0].equals("127.0.0.1"))) return null;
                d = t[1];
            } else if (kind == 2) {
                d = line.startsWith("*.") ? line.substring(2) : line;
            } else {
                d = line;
            }
            if (d.indexOf('.') < 0 || d.indexOf(' ') >= 0 || skip(d)) return null;
            return d;
        }

        static long[] parse(java.io.InputStream in, int kind) throws java.io.IOException {
            java.io.BufferedReader br = new java.io.BufferedReader(
                new java.io.InputStreamReader(in, java.nio.charset.StandardCharsets.UTF_8), 1 << 16);
            long[] a = new long[1 << 16];
            int n = 0;
            String line;
            while ((line = br.readLine()) != null) {
                String d = domainOf(line, kind);
                if (d == null) continue;
                if (n == a.length) a = java.util.Arrays.copyOf(a, n * 2);
                a[n++] = AdStore.hash(d);
            }
            return sortDedupe(a, n);
        }

        static long[] sortDedupe(long[] a, int n) {
            java.util.Arrays.sort(a, 0, n);
            int m = 0;
            for (int i = 0; i < n; i++) if (m == 0 || a[i] != a[m - 1]) a[m++] = a[i];
            return java.util.Arrays.copyOf(a, m);
        }

        static long[] merge(long[][] parts) {
            int n = 0;
            for (long[] p : parts) n += p.length;
            long[] a = new long[n];
            int k = 0;
            for (long[] p : parts) { System.arraycopy(p, 0, a, k, p.length); k += p.length; }
            return sortDedupe(a, n);
        }

        static long[] readBin(java.io.File f) {
            if (!f.exists()) return null;
            try (java.io.DataInputStream in = new java.io.DataInputStream(
                    new java.io.BufferedInputStream(new java.io.FileInputStream(f), 1 << 16))) {
                int n = in.readInt();
                if (n < 0) return null;
                long[] a = new long[n];
                for (int i = 0; i < n; i++) a[i] = in.readLong();
                return a;
            } catch (java.io.IOException e) {
                return null;
            }
        }

        static void writeBin(java.io.File f, long[] a) throws java.io.IOException {
            java.io.File tmp = new java.io.File(f.getPath() + ".tmp");
            try (java.io.DataOutputStream out = new java.io.DataOutputStream(
                    new java.io.BufferedOutputStream(new java.io.FileOutputStream(tmp), 1 << 16))) {
                out.writeInt(a.length);
                for (long x : a) out.writeLong(x);
            }
            if (f.exists()) f.delete();
            if (!tmp.renameTo(f)) throw new java.io.IOException("khong doi ten duoc tep");
        }

        static java.util.Properties props(java.io.File dir) {
            java.util.Properties p = new java.util.Properties();
            java.io.File f = new java.io.File(dir, "ads.props");
            if (f.exists()) {
                try (java.io.FileInputStream in = new java.io.FileInputStream(f)) {
                    p.load(in);
                } catch (java.io.IOException e) {
                }
            }
            return p;
        }

        static void saveProps(java.io.File dir, java.util.Properties p) {
            try (java.io.FileOutputStream out = new java.io.FileOutputStream(new java.io.File(dir, "ads.props"))) {
                p.store(out, null);
            } catch (java.io.IOException e) {
            }
        }

        // Danh sách đã tải về trước đó; null nếu chưa tải lần nào
        static long[] loadSaved(java.io.File dir) {
            long[][] parts = new long[URLS.length][];
            int k = 0;
            for (int i = 0; i < URLS.length; i++) {
                long[] p = readBin(new java.io.File(dir, "ads" + i + ".bin"));
                if (p != null) parts[k++] = p;
            }
            if (k == 0) return null;
            return merge(java.util.Arrays.copyOf(parts, k));
        }

        // Kiểm tra và tải lại khi cần. Trả về danh sách mới nếu có thay đổi, còn không thì null.
        // Dùng ETag để hỏi máy chủ: không đổi thì nhận 304 và không tải lại dữ liệu.
        static long[] refresh(java.io.File dir, boolean wifiOk, String[] urls) {
            if (!wifiOk) return null;
            java.util.Properties pr = props(dir);
            long last = 0;
            try { last = Long.parseLong(pr.getProperty("last", "0")); } catch (NumberFormatException e) { }
            long now = System.currentTimeMillis();
            if (GAP_MS > 0 && now - last < GAP_MS) return null;
            boolean changed = false;
            long[][] parts = new long[urls.length][];
            for (int i = 0; i < urls.length; i++) {
                java.io.File bin = new java.io.File(dir, "ads" + i + ".bin");
                java.net.HttpURLConnection c = null;
                try {
                    c = (java.net.HttpURLConnection) new java.net.URL(urls[i]).openConnection();
                    c.setConnectTimeout(15000);
                    c.setReadTimeout(60000);
                    c.setRequestProperty("User-Agent", "apkforge");
                    String et = pr.getProperty("etag" + i);
                    if (et != null && bin.exists()) c.setRequestProperty("If-None-Match", et);
                    int code = c.getResponseCode();
                    if (code == 200) {
                        long[] a;
                        try (java.io.InputStream in = c.getInputStream()) {
                            a = parse(in, KINDS[i]);
                        }
                        if (a.length < MIN_SRC) throw new java.io.IOException("nguon qua it tên miền");
                        writeBin(bin, a);
                        String tag = c.getHeaderField("ETag");
                        if (tag != null) pr.setProperty("etag" + i, tag); else pr.remove("etag" + i);
                        parts[i] = a;
                        changed = true;
                    } else if (code == 304) {
                        parts[i] = readBin(bin);
                    } else {
                        throw new java.io.IOException("HTTP " + code);
                    }
                } catch (Exception e) {
                    parts[i] = readBin(bin);   // lỗi mạng: dùng bản đã lưu nếu có
                } finally {
                    if (c != null) c.disconnect();
                }
            }
            boolean complete = true;
            for (long[] p : parts) if (p == null) complete = false;
            if (!complete) { saveProps(dir, pr); return null; }   // thiếu nguồn nào thì không áp dụng, lần sau thử lại
            pr.setProperty("last", String.valueOf(now));
            saveProps(dir, pr);
            if (!changed) return null;
            long[] merged = merge(parts);
            return merged.length < MIN_TOTAL ? null : merged;
        }
    }

    // Trang đã tải xong mà chuyển sang tên miền khác không do người dùng bấm (pop-under, chuyển hướng quảng cáo): chặn.
    // Lúc trang còn đang tải thì bỏ qua, để không làm hỏng chuyển hướng của chính trang.
    boolean isAdRedirect(android.webkit.WebView v, android.webkit.WebResourceRequest r) {
        if (!mAdblock || r.getUrl() == null || !r.isForMainFrame() || r.hasGesture()) return false;
        if (v.getProgress() < 100) return false;
        String from = v.getUrl() == null ? null : Uri.parse(v.getUrl()).getHost();
        String to = r.getUrl().getHost();
        if (from == null || to == null || from.isEmpty() || to.isEmpty()) return false;
        return !sameSite(from, to);
    }

    static boolean sameSite(String a, String b) {
        a = a.toLowerCase(java.util.Locale.ROOT);
        b = b.toLowerCase(java.util.Locale.ROOT);
        return a.equals(b) || a.endsWith("." + b) || b.endsWith("." + a);
    }

    // Nội dung rỗng để trang không tải quảng cáo đó
    static android.webkit.WebResourceResponse emptyResponse() {
        return new android.webkit.WebResourceResponse("text/plain", "UTF-8", new java.io.ByteArrayInputStream(new byte[0]));
    }

    // Hàng rào điều hướng (chỉ ứng dụng nhiều trang web): trang chính chỉ được sang các tên miền của những trang đã thêm.
    // Áp dụng cho mọi kiểu chuyển trang: bấm, chuyển hướng máy chủ và JavaScript. Khung con (video, khung quảng cáo) không bị ảnh hưởng.
    static final boolean APK_MULTI = {MULTI};
    static final String[] APK_ALLOW = new String[]{ {ALLOW} };
    private long mFenceToastAt = 0;
    boolean fenceBlocked(android.webkit.WebResourceRequest r) {
        if (!APK_MULTI || r.getUrl() == null || !r.isForMainFrame()) return false;
        Uri u = r.getUrl();
        String sc = u.getScheme() == null ? "" : u.getScheme().toLowerCase(java.util.Locale.ROOT);
        if (sc.equals("about")) return false;
        if (!sc.equals("http") && !sc.equals("https")) return true;   // intent://, market://, tel:, data:... đều chặn
        String h = u.getHost() == null ? "" : u.getHost().toLowerCase(java.util.Locale.ROOT);
        for (String a : APK_ALLOW) if (h.equals(a) || h.endsWith("." + a)) return false;
        return true;
    }
    void fenceToast() {
        long now = System.currentTimeMillis();
        if (now - mFenceToastAt < 3000) return;
        mFenceToastAt = now;
        android.widget.Toast.makeText(MainActivity.this, "Đã chặn: trang không thuộc danh sách của ứng dụng", android.widget.Toast.LENGTH_SHORT).show();
    }
    static android.webkit.WebResourceResponse fenceResponse() {
        String html = "<!doctype html><html><head><meta name=\"viewport\" content=\"width=device-width,initial-scale=1\"></head>"
            + "<body style=\"margin:0;padding:28px;background:#07070d;color:#f4f4fb;font-family:system-ui,sans-serif\">"
            + "<h3 style=\"margin:0 0 10px\">Đã chặn trang này</h3>"
            + "<p style=\"margin:0;line-height:1.5;opacity:.8\">Trang này không thuộc danh sách của ứng dụng. Bấm nút quay lại để tiếp tục.</p></body></html>";
        return new android.webkit.WebResourceResponse("text/html", "UTF-8", new java.io.ByteArrayInputStream(html.getBytes(java.nio.charset.StandardCharsets.UTF_8)));
    }

    // Bọc WebViewClient của Capacitor: giữ nguyên mọi hành vi cũ, chỉ thêm việc tiêm runtime sau khi trang tải xong
    class ApkWebClient extends android.webkit.WebViewClient {
        final android.webkit.WebViewClient p;
        ApkWebClient(android.webkit.WebViewClient p) { this.p = p; }
        @Override public boolean shouldOverrideUrlLoading(android.webkit.WebView v, android.webkit.WebResourceRequest r) {
            if (fenceBlocked(r)) { fenceToast(); return true; } // hàng rào: trang chính không sang tên miền ngoài danh sách
            if (r.getUrl() != null && isAdHost(r.getUrl().getHost())) return true; // chặn chuyển trang sang trang quảng cáo
            if (isAdRedirect(v, r)) return true; // chuyển sang tên miền khác khi không do người dùng bấm
            return p != null ? p.shouldOverrideUrlLoading(v, r) : super.shouldOverrideUrlLoading(v, r);
        }
        @Override public android.webkit.WebResourceResponse shouldInterceptRequest(android.webkit.WebView v, android.webkit.WebResourceRequest r) {
            if (fenceBlocked(r)) return fenceResponse(); // chuyển hướng máy chủ sang tên miền ngoài danh sách: thay bằng trang thông báo
            if (r.getUrl() != null && isAdHost(r.getUrl().getHost())) return emptyResponse();
            return p != null ? p.shouldInterceptRequest(v, r) : super.shouldInterceptRequest(v, r);
        }
        @Override public void onPageStarted(android.webkit.WebView v, String url, android.graphics.Bitmap icon) {
            mPanelOpen = false;
            if (p != null) p.onPageStarted(v, url, icon); else super.onPageStarted(v, url, icon);
        }
        @Override public void onPageFinished(android.webkit.WebView v, String url) {
            if (p != null) p.onPageFinished(v, url); else super.onPageFinished(v, url);
            injectRuntime(v, url);
            if (mPs != null) v.evaluateJavascript(mPs, null); // dự phòng cho WebView cũ; script tự bỏ qua nếu đã chạy
        }
        // Tiêm sớm hơn onPageFinished để chặn quảng cáo ngay khi trang bắt đầu hiện; mỗi trang chỉ tiêm một lần (__apkRt).
        @Override public void onPageCommitVisible(android.webkit.WebView v, String url) {
            if (p != null) p.onPageCommitVisible(v, url); else super.onPageCommitVisible(v, url);
            injectRuntime(v, url);
        }
        @Override public void onReceivedError(android.webkit.WebView v, android.webkit.WebResourceRequest r, android.webkit.WebResourceError e) {
            if (p != null) p.onReceivedError(v, r, e); else super.onReceivedError(v, r, e);
        }
    }

    String mRt = null;
    String mPs = null;
    volatile float mBrightness = -1f; // -1: theo hệ thống

    void applyBrightness(float value) {
        android.view.WindowManager.LayoutParams lp = getWindow().getAttributes();
        lp.screenBrightness = value;
        getWindow().setAttributes(lp);
    }
    volatile boolean mPanelOpen = false; // Đang mở bảng cài đặt video thì tắt cử chỉ chạm đúp / giữ

    // Nạp bảng Video Player Settings vào mọi khung, kể cả iframe player khác tên miền
    void installPlayerScript() {
        try (java.io.InputStream in = getAssets().open("public/__apk/player.js")) {
            java.io.ByteArrayOutputStream bo = new java.io.ByteArrayOutputStream();
            byte[] buf = new byte[8192];
            int n;
            while ((n = in.read(buf)) != -1) bo.write(buf, 0, n);
            mPs = new String(bo.toByteArray(), java.nio.charset.StandardCharsets.UTF_8);
            if (androidx.webkit.WebViewFeature.isFeatureSupported(androidx.webkit.WebViewFeature.DOCUMENT_START_SCRIPT)) {
                androidx.webkit.WebViewCompat.addDocumentStartJavaScript(getBridge().getWebView(), mPs, java.util.Collections.singleton("*"));
            }
        } catch (Exception e) {
            android.util.Log.w("ApkForge", "Khong nap duoc player.js", e);
        }
    }

    // Trang bên ngoài (chế độ Trang web) không có runtime, nên tiêm runtime vào sau khi tải xong.
    // Trang của chính app (host localhost) đã có runtime sẵn nên bỏ qua.
    void injectRuntime(android.webkit.WebView v, String url) {
        String host = android.net.Uri.parse(url == null ? "" : url).getHost();
        if (host == null || host.isEmpty() || host.equals("localhost")) return;
        if (mRt == null) {
            try (java.io.InputStream in = getAssets().open("public/__apk/runtime.js")) {
                java.io.ByteArrayOutputStream bo = new java.io.ByteArrayOutputStream();
                byte[] buf = new byte[8192];
                int n;
                while ((n = in.read(buf)) != -1) bo.write(buf, 0, n);
                mRt = new String(bo.toByteArray(), java.nio.charset.StandardCharsets.UTF_8);
            } catch (Exception e) {
                return;
            }
        }
        v.evaluateJavascript("if(!window.__apkRt){window.__apkRt=1;window.__APK_CFG={splash:{on:false},security:{},target:'',multi:{MULTI}};\n"
            + mRt + "\n}", null);
    }

    boolean mBgAsked = false;

    // Hỏi cho phép chạy nền khi bắt đầu phát video; mỗi lần mở app chỉ hỏi một lần
    void askBackground() {
        if (!BG || mBgAsked || Build.VERSION.SDK_INT < 23) return;
        PowerManager pm = (PowerManager) getSystemService(Context.POWER_SERVICE);
        if (pm.isIgnoringBatteryOptimizations(getPackageName())) return;
        mBgAsked = true;
        new android.app.AlertDialog.Builder(this)
            .setTitle("Cho phép chạy nền")
            .setMessage("Để video tiếp tục phát khi bạn thoát ứng dụng, hãy chọn \"Không hạn chế\" cho ứng dụng này. Trên ColorOS/Realme, bật thêm \"Tự khởi chạy\".")
            .setPositiveButton("Cho phép", new android.content.DialogInterface.OnClickListener() {
                public void onClick(android.content.DialogInterface d, int w) {
                    openIntent(new Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS, Uri.parse("package:" + getPackageName())));
                }
            })
            .setNeutralButton("Tự khởi chạy", new android.content.DialogInterface.OnClickListener() {
                public void onClick(android.content.DialogInterface d, int w) { new NativeBridge().openAutostart(); }
            })
            .setNegativeButton("Để sau", null)
            .show();
    }

    void openIntent(Intent i) {
        try {
            startActivity(i);
        } catch (Exception e) {
            startActivity(new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:" + getPackageName())));
        }
    }

    // ---------- Toàn màn hình video: bọc khung native để hỗ trợ tua 10 giây và PiP ----------
    android.view.View mCustomView;
    android.webkit.WebChromeClient.CustomViewCallback mCustomViewCb;
    int mPrevOrientation = android.content.pm.ActivityInfo.SCREEN_ORIENTATION_UNSPECIFIED;
    int mPrevSysUi = 0;

    int dp(float value) { return (int) (value * getResources().getDisplayMetrics().density + 0.5f); }

    // Bắt double-tap ở lớp native vì khi video fullscreen, WebView chuyển touch sang custom view;
    // document-level JavaScript không còn nhận pointer events. Dải dưới vẫn dành cho seekbar gốc.
    class VideoFullscreenFrame extends android.widget.FrameLayout {
        final MainActivity host;
        long lastTapAt = 0;
        float lastTapX = 0, lastTapY = 0;
        boolean consumeSecondTap = false;
        boolean holdActive = false;
        boolean holdTriggered = false;
        boolean holdConsumed = false;
        long holdDownTime = 0;
        float downX = 0, downY = 0;
        final android.os.Handler holdHandler = new android.os.Handler(android.os.Looper.getMainLooper());
        final Runnable startFastForward = new Runnable() {
            @Override public void run() {
                if (!holdActive || holdTriggered) return;
                holdTriggered = true;
                holdConsumed = true;
                lastTapAt = 0;
                // Cancel JW Player's original press before its long-press menu can appear.
                dispatchCancelToPlayer();
                host.setFullscreenVideoRate(2.0f);
            }
        };

        VideoFullscreenFrame(Context c, MainActivity h) {
            super(c);
            host = h;
            setFocusable(false);
            setLongClickable(false);
        }

        void dispatchCancelToPlayer() {
            long now = android.os.SystemClock.uptimeMillis();
            android.view.MotionEvent cancel = android.view.MotionEvent.obtain(
                holdDownTime, now, android.view.MotionEvent.ACTION_CANCEL, downX, downY, 0);
            try { super.dispatchTouchEvent(cancel); }
            finally { cancel.recycle(); }
        }

        void stopFastForward() {
            holdHandler.removeCallbacks(startFastForward);
            if (holdTriggered) host.setFullscreenVideoRate(1.0f);
            holdActive = false;
            holdTriggered = false;
        }

        @Override public boolean dispatchTouchEvent(android.view.MotionEvent ev) {
            if (host.mPanelOpen) { stopFastForward(); holdConsumed = false; return super.dispatchTouchEvent(ev); }
            int action = ev.getActionMasked();
            // Khi x2 đã bật, giữ chuỗi chạm khỏi JW Player cho đến lúc người dùng nhả tay.
            if (holdConsumed) {
                if (action == android.view.MotionEvent.ACTION_UP || action == android.view.MotionEvent.ACTION_CANCEL) {
                    stopFastForward();
                    holdConsumed = false;
                }
                return true;
            }

            if (action == android.view.MotionEvent.ACTION_DOWN) {
                stopFastForward();
                float x = ev.getX(), y = ev.getY();
                downX = x;
                downY = y;
                boolean videoArea = getHeight() > 0
                    && y > getHeight() * 0.14f && y < getHeight() * 0.78f;
                if (videoArea) {
                    holdDownTime = ev.getDownTime();
                    holdActive = true;
                    holdHandler.postDelayed(startFastForward, 300);
                    long now = System.currentTimeMillis();
                    float dx = x - lastTapX, dy = y - lastTapY;
                    boolean second = lastTapAt > 0 && now - lastTapAt <= 330
                        && (dx * dx + dy * dy) <= dp(72) * dp(72);
                    if (second) {
                        holdHandler.removeCallbacks(startFastForward);
                        holdActive = false;
                        lastTapAt = 0;
                        consumeSecondTap = true;
                        if (x < getWidth() * 0.45f) host.seekFullscreenVideo(-10);
                        else if (x > getWidth() * 0.55f) host.seekFullscreenVideo(10);
                    } else {
                        lastTapAt = now;
                        lastTapX = x;
                        lastTapY = y;
                    }
                } else {
                    lastTapAt = 0;
                }
            }

            if (action == android.view.MotionEvent.ACTION_MOVE && holdActive && !holdTriggered) {
                if (Math.abs(ev.getX() - downX) > dp(14) || Math.abs(ev.getY() - downY) > dp(14)) {
                    holdHandler.removeCallbacks(startFastForward);
                    holdActive = false; // Kéo thanh điều khiển không kích hoạt x2.
                }
            }
            if (action == android.view.MotionEvent.ACTION_UP || action == android.view.MotionEvent.ACTION_CANCEL) {
                stopFastForward();
            }
            if (consumeSecondTap) {
                if (action == android.view.MotionEvent.ACTION_UP || action == android.view.MotionEvent.ACTION_CANCEL) consumeSecondTap = false;
                return true;
            }
            return super.dispatchTouchEvent(ev);
        }
    }

    // Tải tệp qua DownloadManager: hệ thống tự ghi vào Tải xuống, kèm cookie và trang nguồn để tải được video cần đăng nhập hoặc chống hotlink.
    // Trên Android 9 trở xuống app cần quyền bộ nhớ, nên xin quyền trước rồi báo người dùng bấm tải lại.
    void startDownload(final String url, final String fileName, final String userAgent, final String mime) {
        runOnUiThread(new Runnable() { public void run() {
            if (url == null || !(url.startsWith("http://") || url.startsWith("https://"))) {
                toastOnUi("Liên kết này không tải trực tiếp được");
                return;
            }
            if (Build.VERSION.SDK_INT < 29 && checkSelfPermission(android.Manifest.permission.WRITE_EXTERNAL_STORAGE) != PackageManager.PERMISSION_GRANTED) {
                requestPermissions(new String[]{android.Manifest.permission.WRITE_EXTERNAL_STORAGE}, 104);
                toastOnUi("Hãy cấp quyền bộ nhớ rồi bấm tải lại");
                return;
            }
            try {
                android.webkit.WebView wv = getBridge().getWebView();
                String name = (fileName == null || fileName.trim().isEmpty()) ? "tep" : fileName.trim();
                name = name.replace('/', '_').replace('\\', '_');
                android.app.DownloadManager.Request req = new android.app.DownloadManager.Request(android.net.Uri.parse(url));
                String cookie = android.webkit.CookieManager.getInstance().getCookie(url);
                if (cookie != null && !cookie.isEmpty()) req.addRequestHeader("Cookie", cookie);
                String ref = wv.getUrl();
                if (ref != null && !ref.isEmpty()) req.addRequestHeader("Referer", ref);
                String ua = (userAgent != null && !userAgent.isEmpty()) ? userAgent : wv.getSettings().getUserAgentString();
                if (ua != null && !ua.isEmpty()) req.addRequestHeader("User-Agent", ua);
                if (mime != null && !mime.isEmpty()) req.setMimeType(mime);
                req.setTitle(name);
                req.setNotificationVisibility(android.app.DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED);
                req.setDestinationInExternalPublicDir(android.os.Environment.DIRECTORY_DOWNLOADS, name);
                ((android.app.DownloadManager) getSystemService(Context.DOWNLOAD_SERVICE)).enqueue(req);
                toastOnUi("Đang tải " + name + ". Xem tiến trình ở thanh thông báo");
            } catch (Exception e) {
                toastOnUi("Không tải được: " + e.getMessage());
            }
        } });
    }

    // Chạm đúp hai bên video để tua 10 giây (cả khi xem thường và toàn màn hình). Bắt ở lớp Activity nên hoạt động cả khi player nằm trong iframe.
    long mSeekTapAt = 0;
    float mSeekTapX = 0, mSeekTapY = 0;
    boolean mSeekConsume = false;

    @Override
    public boolean dispatchTouchEvent(android.view.MotionEvent ev) {
        int action = ev.getActionMasked();
        if (mSeekConsume) {
            if (action == android.view.MotionEvent.ACTION_UP || action == android.view.MotionEvent.ACTION_CANCEL) mSeekConsume = false;
            return true;
        }
        android.webkit.WebView wv = getBridge() == null ? null : getBridge().getWebView();
        if (wv == null || !mPipAvailable || mPanelOpen) return super.dispatchTouchEvent(ev);
        if (action == android.view.MotionEvent.ACTION_DOWN) {
            int[] loc = new int[2];
            wv.getLocationOnScreen(loc);
            float x = ev.getRawX() - loc[0], y = ev.getRawY() - loc[1];
            int w = wv.getWidth(), h = wv.getHeight();
            boolean band = w > 0 && h > 0 && x >= 0 && x <= w && y > h * 0.14f && y < h * 0.78f;
            long now = System.currentTimeMillis();
            if (band && mSeekTapAt > 0 && now - mSeekTapAt <= 330
                    && (x - mSeekTapX) * (x - mSeekTapX) + (y - mSeekTapY) * (y - mSeekTapY) <= dp(72) * dp(72)) {
                mSeekTapAt = 0;
                if (x < w * 0.45f || x > w * 0.55f) {
                    mSeekConsume = true;
                    seekFullscreenVideo(x < w * 0.45f ? -10 : 10);
                    return true;
                }
            } else if (band) {
                mSeekTapAt = now; mSeekTapX = x; mSeekTapY = y;
            } else {
                mSeekTapAt = 0;
            }
        }
        return super.dispatchTouchEvent(ev);
    }

    void seekFullscreenVideo(final int seconds) {
        try {
            getBridge().getWebView().evaluateJavascript(
                "(function(){try{if(window.__apkFrameCmd&&window.__apkFrameCmd('seek'," + seconds + "))return 'frame';return window.__apkSeekActiveVideo ? window.__apkSeekActiveVideo(" + seconds + ") : false}catch(e){return false}})()", value -> {
                    // Toàn màn hình thì chỉ báo trong trang bị che, nên báo bằng thông báo nổi
                    if (mCustomView != null && !"\"frame\"".equals(value)) toastOnUi("true".equals(value) ? ((seconds > 0 ? "+" : "-") + Math.abs(seconds) + "s") : "Không tua được");
                });
        } catch (Exception e) {}
    }

    void setFullscreenVideoRate(final float rate) {
        try {
            getBridge().getWebView().evaluateJavascript(
                "(function(){try{if(window.__apkFrameCmd&&window.__apkFrameCmd('rate'," + rate + "))return true;return window.__apkSetActiveVideoRate ? window.__apkSetActiveVideoRate(" + rate + ") : false}catch(e){return false}})()", null);
        } catch (Exception e) {}
    }

    void showCustomView(android.view.View view, android.webkit.WebChromeClient.CustomViewCallback cb) {
        if (mCustomView != null) { cb.onCustomViewHidden(); return; }
        android.view.Window w = getWindow();
        android.view.ViewGroup root = (android.view.ViewGroup) w.getDecorView().findViewById(android.R.id.content);
        VideoFullscreenFrame frame = new VideoFullscreenFrame(this, this);
        frame.setBackgroundColor(android.graphics.Color.BLACK);
        // Parent intercepts long-hold and cancels the original player touch before JW opens its info panel.
        view.setLongClickable(false);
        view.setOnLongClickListener(null);
        view.setHapticFeedbackEnabled(false);
        try { getBridge().getWebView().evaluateJavascript("window.__apkPipBtn && window.__apkPipBtn(false)", null); } catch (Exception ignored) {}
        frame.addView(view, new android.widget.FrameLayout.LayoutParams(
                android.view.ViewGroup.LayoutParams.MATCH_PARENT, android.view.ViewGroup.LayoutParams.MATCH_PARENT));
        mCustomView = frame;
        mCustomViewCb = cb;
        mPipVideo = true; mPipAvailable = true; // Video đang mở ở chế độ fullscreen, kể cả khi được nhúng trong iframe.
        mPrevSysUi = w.getDecorView().getSystemUiVisibility();
        mPrevOrientation = getRequestedOrientation();
        root.addView(frame, new android.view.ViewGroup.LayoutParams(
                android.view.ViewGroup.LayoutParams.MATCH_PARENT, android.view.ViewGroup.LayoutParams.MATCH_PARENT));
        w.getDecorView().setSystemUiVisibility(
                android.view.View.SYSTEM_UI_FLAG_FULLSCREEN
                | android.view.View.SYSTEM_UI_FLAG_HIDE_NAVIGATION
                | android.view.View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY
                | android.view.View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN
                | android.view.View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION
                | android.view.View.SYSTEM_UI_FLAG_LAYOUT_STABLE);
        try { setRequestedOrientation(android.content.pm.ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE); } catch (Exception e) {}
    }

    void hideCustomView() {
        if (mCustomView == null) return;
        android.view.Window w = getWindow();
        android.view.ViewGroup root = (android.view.ViewGroup) w.getDecorView().findViewById(android.R.id.content);
        root.removeView(mCustomView);
        mCustomView = null;
        mBrightness = -1f; // thoát toàn màn hình thì trả độ sáng về hệ thống
        applyBrightness(-1f);
        mPipVideo = false;
        mPipAvailable = false;
        w.getDecorView().setSystemUiVisibility(mPrevSysUi);
        try { setRequestedOrientation(mPrevOrientation); } catch (Exception e) {}
        android.webkit.WebChromeClient.CustomViewCallback cb = mCustomViewCb;
        mCustomViewCb = null;
        if (cb != null) cb.onCustomViewHidden();
        try { getBridge().getWebView().evaluateJavascript("window.__apkSyncMedia && window.__apkSyncMedia(); window.__apkPipBtn && window.__apkPipBtn(true)", null); } catch (Exception e) {}
    }

    // ---------- Hình trong hình (PiP) ----------
    volatile boolean mPipVideo = false; // Chỉ true khi có video thực sự đang phát hoặc custom fullscreen.
    volatile boolean mPipAvailable = false; // Có phần tử video/player iframe để mở PiP thủ công.

    void enterPipNow() {
        if (Build.VERSION.SDK_INT < 26 || (!mPipAvailable && mCustomView == null)) return;
        try {
            android.app.PictureInPictureParams params = new android.app.PictureInPictureParams.Builder()
                .setAspectRatio(new android.util.Rational(16, 9)).build();
            boolean entered = enterPictureInPictureMode(params);
            if (!entered) toastOnUi("Thiết bị chưa cho phép cửa sổ nổi cho ứng dụng này.");
        } catch (Exception e) { toastOnUi("Không thể mở cửa sổ nổi trên thiết bị này."); }
    }

    // Bấm Home khi đang phát video hoặc đang ở fullscreen video thì vào PiP.
    @Override
    protected void onUserLeaveHint() {
        super.onUserLeaveHint();
        if ((!mPipVideo && mCustomView == null) || Build.VERSION.SDK_INT < 26) return;
        enterPipNow();
    }

    @Override
    public void onPictureInPictureModeChanged(boolean inPip, android.content.res.Configuration cfg) {
        super.onPictureInPictureModeChanged(inPip, cfg);
        try {
            android.webkit.WebView wv = getBridge().getWebView();
            if (inPip) wv.onResume(); // giữ WebView chạy trong PiP.
            if (mCustomView == null) wv.evaluateJavascript("window.__apkPip && window.__apkPip(" + inPip + ")", null);
            else wv.evaluateJavascript("window.__apkSyncMedia && window.__apkSyncMedia()", null);
        } catch (Exception e) {}
    }

    @Override
    public void onPause() {
        super.onPause();
        // Đang ở hình trong hình thì vẫn giữ WebView chạy để video không dừng
        if (BG || (Build.VERSION.SDK_INT >= 24 && isInPictureInPictureMode())) {
            WebView wv = getBridge().getWebView();
            wv.onResume();
            wv.resumeTimers();
        }
    }

    @Override
    public void onDestroy() {
        stopService(new Intent(this, KeepService.class));
        if (mRecv != null) { try { unregisterReceiver(mRecv); } catch (Exception e) {} }
        if (mSession != null) mSession.release();
        super.onDestroy();
    }

    class NativeBridge {
        // -1: không hỗ trợ (Android 7 trở xuống), 0: chưa bật, 1: đã bật
        @JavascriptInterface
        public int adblockState() {
            if (Build.VERSION.SDK_INT < 26) return -1;
            return MainActivity.this.mAdblock ? 1 : 0;
        }

        @JavascriptInterface
        public boolean isAdHost(String host) {
            return MainActivity.this.isAdHost(host);
        }

        @JavascriptInterface
        public void setPipVideo(boolean on) {
            MainActivity.this.mPipVideo = on;
        }

        @JavascriptInterface
        public void setPipAvailable(boolean on) {
            MainActivity.this.mPipAvailable = on;
        }

        @JavascriptInterface
        public boolean isPipSupported() {
            return Build.VERSION.SDK_INT >= 26;
        }

        // Nút "Cửa sổ nổi" trong trang hoặc lớp fullscreen native.
        @JavascriptInterface
        public void enterPip() {
            MainActivity.this.runOnUiThread(new Runnable() {
                public void run() { MainActivity.this.enterPipNow(); }
            });
        }

        // Độ sáng màn hình của app (0..1); chưa chỉnh thì đọc theo hệ thống
        @JavascriptInterface
        public float getBrightness() {
            float b = mBrightness;
            if (b >= 0) return b;
            return Settings.System.getInt(getContentResolver(), Settings.System.SCREEN_BRIGHTNESS, 128) / 255f;
        }

        @JavascriptInterface
        public void setBrightness(final float value) {
            mBrightness = Math.max(0.01f, Math.min(1f, value));
            MainActivity.this.runOnUiThread(new Runnable() { public void run() { applyBrightness(mBrightness); } });
        }

        // Âm lượng media của điện thoại (0..1)
        @JavascriptInterface
        public float getVolume() {
            android.media.AudioManager am = (android.media.AudioManager) getSystemService(Context.AUDIO_SERVICE);
            return am.getStreamVolume(android.media.AudioManager.STREAM_MUSIC) / (float) am.getStreamMaxVolume(android.media.AudioManager.STREAM_MUSIC);
        }

        @JavascriptInterface
        public void setVolume(float value) {
            android.media.AudioManager am = (android.media.AudioManager) getSystemService(Context.AUDIO_SERVICE);
            int max = am.getStreamMaxVolume(android.media.AudioManager.STREAM_MUSIC);
            try {
                am.setStreamVolume(android.media.AudioManager.STREAM_MUSIC, Math.round(Math.max(0f, Math.min(1f, value)) * max), 0);
            } catch (SecurityException e) {
                android.util.Log.w("ApkForge", "Khong doi duoc am luong", e);
            }
        }

        @JavascriptInterface
        public void setPanelOpen(boolean on) {
            MainActivity.this.mPanelOpen = on;
        }

        @JavascriptInterface
        public void enableAdblock() {
            MainActivity.this.mAdblock = true;
            MainActivity.this.getSharedPreferences(ADB_PREFS, Context.MODE_PRIVATE).edit().putBoolean(ADB_KEY, true).apply();
        }

        @JavascriptInterface
        public void showNotification(String title, String text) {
            NotificationManager nm = (NotificationManager) MainActivity.this.getSystemService(Context.NOTIFICATION_SERVICE);
            Notification.Builder nb;
            if (Build.VERSION.SDK_INT >= 26) {
                nm.createNotificationChannel(new NotificationChannel(CH, "Thông báo", NotificationManager.IMPORTANCE_DEFAULT));
                nb = new Notification.Builder(MainActivity.this, CH);
            } else {
                nb = new Notification.Builder(MainActivity.this);
            }
            nb.setSmallIcon(MainActivity.this.getApplicationInfo().icon).setContentTitle(title).setContentText(text).setAutoCancel(true);
            nm.notify((int) (System.currentTimeMillis() % 100000), nb.build());
        }

        @JavascriptInterface
        public String readClipboard() {
            ClipboardManager cm = (ClipboardManager) MainActivity.this.getSystemService(Context.CLIPBOARD_SERVICE);
            if (cm == null || !cm.hasPrimaryClip() || cm.getPrimaryClip().getItemCount() == 0) return "";
            CharSequence t = cm.getPrimaryClip().getItemAt(0).coerceToText(MainActivity.this);
            return t == null ? "" : t.toString();
        }

        @JavascriptInterface
        public void writeClipboard(String text) {
            ClipboardManager cm = (ClipboardManager) MainActivity.this.getSystemService(Context.CLIPBOARD_SERVICE);
            if (cm != null) cm.setPrimaryClip(ClipData.newPlainText("", text));
        }

        @JavascriptInterface
        public void keepAlive(boolean on) {
            if (!BG) return;
            if (on) MainActivity.this.getWindow().getDecorView().postDelayed(new Runnable() { public void run() { askBackground(); } }, 1500);
            Intent i = new Intent(MainActivity.this, KeepService.class);
            if (on) {
                try {
                    if (Build.VERSION.SDK_INT >= 26) MainActivity.this.startForegroundService(i);
                    else MainActivity.this.startService(i);
                } catch (Exception e) {
                }
            } else if (KeepService.sInst != null) {
                KeepService.sInst.detach();   // tạm dừng: giữ thông báo media trên thanh thông báo
            }
        }

        @JavascriptInterface
        public String status() {
            StringBuilder miss = new StringBuilder();
            for (String p : RT) {
                if (applies(p) && MainActivity.this.checkSelfPermission(p) != PackageManager.PERMISSION_GRANTED) {
                    if (miss.length() > 0) miss.append(',');
                    miss.append('"').append(p.replace("android.permission.", "")).append('"');
                }
            }
            NotificationManager nm = (NotificationManager) MainActivity.this.getSystemService(Context.NOTIFICATION_SERVICE);
            boolean notif = !NOTIF || Build.VERSION.SDK_INT < 33 || MainActivity.this.checkSelfPermission("android.permission.POST_NOTIFICATIONS") == PackageManager.PERMISSION_GRANTED;
            if (NOTIF && Build.VERSION.SDK_INT >= 24) notif = notif && nm.areNotificationsEnabled();
            PowerManager pm = (PowerManager) MainActivity.this.getSystemService(Context.POWER_SERVICE);
            boolean battery = !BATTERY || Build.VERSION.SDK_INT < 23 || pm.isIgnoringBatteryOptimizations(MainActivity.this.getPackageName());
            boolean bgLoc = !BGLOC || Build.VERSION.SDK_INT < 29 || MainActivity.this.checkSelfPermission("android.permission.ACCESS_BACKGROUND_LOCATION") == PackageManager.PERMISSION_GRANTED;
            boolean exact = !EXACT || Build.VERSION.SDK_INT < 31 || ((AlarmManager) MainActivity.this.getSystemService(Context.ALARM_SERVICE)).canScheduleExactAlarms();
            return "{\"notif\":" + notif + ",\"battery\":" + battery + ",\"bgLoc\":" + bgLoc + ",\"exact\":" + exact + ",\"auto\":" + BG + ",\"missing\":[" + miss + "]}";
        }

        @JavascriptInterface
        public void askPermissions() {
            MainActivity.this.runOnUiThread(new Runnable() { public void run() { askAll(); } });
        }

        @JavascriptInterface
        public void requestNotif() {
            MainActivity.this.runOnUiThread(new Runnable() { public void run() {
                if (Build.VERSION.SDK_INT >= 33 && MainActivity.this.checkSelfPermission("android.permission.POST_NOTIFICATIONS") != PackageManager.PERMISSION_GRANTED) {
                    MainActivity.this.requestPermissions(new String[]{"android.permission.POST_NOTIFICATIONS"}, 103);
                } else {
                    notifResult(notifOk());
                }
            } });
        }

        // Lưu tệp (dữ liệu base64) vào thư mục Tải xuống
        @JavascriptInterface
        public void saveFile(String b64, String name, String mime) {
            try {
                byte[] data = android.util.Base64.decode(b64, android.util.Base64.DEFAULT);
                String fn = ((name == null || name.trim().isEmpty()) ? "tep" : name.trim()).replaceAll("[^A-Za-z0-9._-]", "_");
                if (Build.VERSION.SDK_INT >= 29) {
                    android.content.ContentValues cv = new android.content.ContentValues();
                    cv.put(android.provider.MediaStore.Downloads.DISPLAY_NAME, fn);
                    cv.put(android.provider.MediaStore.Downloads.MIME_TYPE, mime == null ? "application/octet-stream" : mime);
                    cv.put(android.provider.MediaStore.Downloads.RELATIVE_PATH, android.os.Environment.DIRECTORY_DOWNLOADS);
                    android.net.Uri uri = MainActivity.this.getContentResolver().insert(android.provider.MediaStore.Downloads.EXTERNAL_CONTENT_URI, cv);
                    if (uri == null) throw new java.io.IOException("không tạo được tệp");
                    java.io.OutputStream os = MainActivity.this.getContentResolver().openOutputStream(uri);
                    if (os == null) throw new java.io.IOException("không mở được tệp");
                    try { os.write(data); } finally { os.close(); }
                } else {
                    if (MainActivity.this.checkSelfPermission("android.permission.WRITE_EXTERNAL_STORAGE") != PackageManager.PERMISSION_GRANTED) {
                        MainActivity.this.runOnUiThread(new Runnable() { public void run() {
                            MainActivity.this.requestPermissions(new String[]{"android.permission.WRITE_EXTERNAL_STORAGE"}, 104);
                        } });
                        toastOnUi("Hãy cấp quyền bộ nhớ rồi bấm Lưu lại");
                        return;
                    }
                    java.io.File dir = android.os.Environment.getExternalStoragePublicDirectory(android.os.Environment.DIRECTORY_DOWNLOADS);
                    dir.mkdirs();
                    java.io.FileOutputStream fos = new java.io.FileOutputStream(new java.io.File(dir, fn));
                    try { fos.write(data); } finally { fos.close(); }
                }
                toastOnUi("Đã lưu " + fn + " vào thư mục Tải xuống");
            } catch (Exception e) {
                toastOnUi("Không lưu được tệp: " + e.getMessage());
            }
        }

        // Link http(s) có thuộc tính download: JS gọi hàm này để tải qua DownloadManager
        @JavascriptInterface
        public void downloadUrl(String url, String name) {
            startDownload(url, name, null, null);
        }

        @JavascriptInterface
        public void toast(String msg) {
            toastOnUi(msg);
        }

        // Trang web gọi khi đang phát (tiêu đề, phụ đề, đang phát?, có bài trước?, có bài sau?, URL ảnh bìa)
        @JavascriptInterface
        public void showMedia(final String title, final String sub, final boolean playing, final boolean hasPrev, final boolean hasNext, final String art) {
            MainActivity.this.runOnUiThread(new Runnable() { public void run() { updateMedia(title, sub, playing, hasPrev, hasNext, art); } });
        }

        @JavascriptInterface
        public void hideMedia() {
            MainActivity.this.runOnUiThread(new Runnable() { public void run() { hideMediaNotif(); } });
        }

        // Mở cài đặt của ứng dụng (pkg) nếu đã cài; chưa cài thì mở danh sách tối ưu pin
        @JavascriptInterface
        public void openBgSettings(final String pkg) {
            MainActivity.this.runOnUiThread(new Runnable() { public void run() {
                String p = (pkg == null || pkg.trim().isEmpty()) ? getPackageName() : pkg.trim();
                try {
                    getPackageManager().getPackageInfo(p, 0);
                    openIntent(new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:" + p)));
                } catch (Exception e) {
                    openIntent(new Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS));
                }
            } });
        }

        @JavascriptInterface
        public void openAppSettings() {
            MainActivity.this.runOnUiThread(new Runnable() { public void run() {
                openIntent(new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:" + MainActivity.this.getPackageName())));
            } });
        }

        @JavascriptInterface
        public void openNotifSettings() {
            MainActivity.this.runOnUiThread(new Runnable() { public void run() {
                Intent i = Build.VERSION.SDK_INT >= 26
                    ? new Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS).putExtra(Settings.EXTRA_APP_PACKAGE, MainActivity.this.getPackageName())
                    : new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:" + MainActivity.this.getPackageName()));
                openIntent(i);
            } });
        }

        @JavascriptInterface
        public void askBattery() {
            MainActivity.this.runOnUiThread(new Runnable() { public void run() {
                openIntent(new Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS, Uri.parse("package:" + MainActivity.this.getPackageName())));
            } });
        }

        @JavascriptInterface
        public void openExactAlarm() {
            MainActivity.this.runOnUiThread(new Runnable() { public void run() {
                openIntent(new Intent(Settings.ACTION_REQUEST_SCHEDULE_EXACT_ALARM, Uri.parse("package:" + MainActivity.this.getPackageName())));
            } });
        }

        @JavascriptInterface
        public void openAutostart() {
            MainActivity.this.runOnUiThread(new Runnable() { public void run() {
                String[][] known = {
                    {"com.miui.securitycenter", "com.miui.permcenter.autostart.AutoStartManagementActivity"},
                    {"com.coloros.safecenter", "com.coloros.safecenter.permission.startup.StartupAppListActivity"},
                    {"com.oppo.safe", "com.oppo.safe.permission.startup.StartupAppListActivity"},
                    {"com.vivo.permissionmanager", "com.vivo.permissionmanager.activity.BgStartUpManagerActivity"},
                    {"com.iqoo.secure", "com.iqoo.secure.ui.phoneoptimize.BgStartUpManager"},
                    {"com.huawei.systemmanager", "com.huawei.systemmanager.startupmgr.ui.StartupNormalAppListActivity"},
                    {"com.samsung.android.lool", "com.samsung.android.sm.ui.battery.BatteryActivity"}
                };
                for (String[] k : known) {
                    try {
                        Intent i = new Intent();
                        i.setComponent(new ComponentName(k[0], k[1]));
                        MainActivity.this.startActivity(i);
                        return;
                    } catch (Exception e) {
                    }
                }
                openIntent(new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:" + MainActivity.this.getPackageName())));
            } });
        }
    }
}
'''
JAVA_KEEP = r'''package {PKG};

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.Service;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.os.Build;
import android.os.IBinder;

public class KeepService extends Service {
    static KeepService sInst;
    static Notification sLast;   // thông báo media mới nhất, dịch vụ dùng chung để chỉ hiện một thông báo
    boolean detached = false;

    @Override
    public void onCreate() {
        super.onCreate();
        sInst = this;
    }

    // Tạm dừng: tách thông báo khỏi dịch vụ nhưng giữ lại trên thanh thông báo
    void detach() {
        detached = true;
        stopForeground(STOP_FOREGROUND_DETACH);
        stopSelf();
    }

    @Override
    public void onDestroy() {
        sInst = null;
        if (!detached) stopForeground(STOP_FOREGROUND_REMOVE);
        super.onDestroy();
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        detached = false;
        NotificationManager nm = (NotificationManager) getSystemService(NOTIFICATION_SERVICE);
        Notification.Builder nb;
        if (Build.VERSION.SDK_INT >= 26) {
            nm.createNotificationChannel(new NotificationChannel("apk_keep", "Phát nền", NotificationManager.IMPORTANCE_LOW));
            nb = new Notification.Builder(this, "apk_keep");
        } else {
            nb = new Notification.Builder(this);
        }
        nb.setSmallIcon(getApplicationInfo().icon).setContentTitle(getApplicationInfo().loadLabel(getPackageManager()).toString()).setContentText("Đang phát nội dung").setOngoing(true);
        Notification n = sLast != null ? sLast : nb.build();
        if (Build.VERSION.SDK_INT >= 29) startForeground(MainActivity.MEDIA_ID, n, ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK);
        else startForeground(MainActivity.MEDIA_ID, n);
        return START_NOT_STICKY;
    }

    @Override
    public IBinder onBind(Intent intent) { return null; }
}
'''
mains = list((A / 'app' / 'src' / 'main' / 'java').rglob('MainActivity.java'))
if mains:
    mp = mains[0]
    pkg = re.search(r'^package\s+([\w.]+);', mp.read_text('utf-8'), re.M).group(1)
    mp.write_text(JAVA_MAIN.replace('{PKG}', pkg).replace('{MULTI}', 'true' if mode == 'multi' else 'false').replace('{ALLOW}', ', '.join('"%s"' % h for h in ALLOW_HOSTS)).replace('{RT}', ', '.join('"android.permission.%s"' % p for p in rt)).replace('{BG}', 'true' if BG else 'false').replace('{BGLOC}', 'true' if BGLOC else 'false').replace('{EXACT}', 'true' if EXACT else 'false').replace('{NOTIF}', 'true' if NOTIF else 'false').replace('{BATTERY}', 'true' if BATTERY else 'false'), 'utf-8')
    (mp.parent / 'KeepService.java').write_text(JAVA_KEEP.replace('{PKG}', pkg), 'utf-8')
    mf = A / 'app' / 'src' / 'main' / 'AndroidManifest.xml'
    ms = mf.read_text('utf-8')
    if BG and 'KeepService' not in ms:
        ms = ms.replace('</manifest>', '    <uses-permission android:name="android.permission.FOREGROUND_SERVICE_MEDIA_PLAYBACK" />\n</manifest>')
        ms = ms.replace('</application>', '    <service android:name=".KeepService" android:exported="false" android:foregroundServiceType="mediaPlayback" />\n    </application>')
        mf.write_text(ms, 'utf-8')
else:
    print('WARN: khong tim thay MainActivity')

# ---------- 7. Icon ----------
icon = B / 'icon.png'
if icon.exists():
    need('PIL', 'pillow')
    from PIL import Image, ImageDraw
    src = Image.open(icon).convert('RGBA')
    for dpi, px in {'mdpi': 48, 'hdpi': 72, 'xhdpi': 96, 'xxhdpi': 144, 'xxxhdpi': 192}.items():
        d = A / 'app' / 'src' / 'main' / 'res' / ('mipmap-' + dpi)
        d.mkdir(parents=True, exist_ok=True)
        im = src.resize((px, px), Image.LANCZOS)
        im.save(d / 'ic_launcher.png')
        im.save(d / 'ic_launcher_foreground.png')
        mask = Image.new('L', (px * 4, px * 4), 0)
        ImageDraw.Draw(mask).ellipse((0, 0, px * 4 - 1, px * 4 - 1), fill=255)
        mask = mask.resize((px, px), Image.LANCZOS)
        rd = Image.new('RGBA', (px, px), (0, 0, 0, 0)); rd.paste(im, (0, 0), mask)
        rd.save(d / 'ic_launcher_round.png')
    shutil.rmtree(A / 'app' / 'src' / 'main' / 'res' / 'mipmap-anydpi-v26', ignore_errors=True)

# ---------- 8. Build ----------
gw = A / 'gradlew'
os.chmod(gw, 0o755)
sh('./gradlew assembleDebug --no-daemon --stacktrace', cwd=A)
apk = A / 'app' / 'build' / 'outputs' / 'apk' / 'debug' / 'app-debug.apk'
Path('out').mkdir(exist_ok=True)
safe = re.sub(r'[^A-Za-z0-9_.-]+', '_', cfg['appName']).strip('_') or 'app'
shutil.copy(apk, Path('out') / (safe + '-' + cfg.get('version', '1.0.0') + '.apk'))
print('DONE')
