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
elif mode == 'url':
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
if ENC:
    pub['enc'] = ENC
(www / '__apk' / 'runtime.js').write_text((Path('.apkforge') / 'runtime.js').read_text('utf-8'), 'utf-8')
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
if cfg.get('links') == 'app' or mode == 'url':
    capcfg['server']['allowNavigation'] = ['*']
(W / 'capacitor.config.json').write_text(json.dumps(capcfg, ensure_ascii=False))
sh('npm install --no-audit --no-fund @capacitor/core@7 @capacitor/cli@7 @capacitor/android@7', cwd=W)
sh('npx cap add android', cwd=W)
A = W / 'android'

# ---------- 4. Gradle ----------
vg = A / 'variables.gradle'
vg.write_text(re.sub(r'minSdkVersion\s*=\s*\d+', 'minSdkVersion = %d' % min_sdk, vg.read_text()))
bg = A / 'app' / 'build.gradle'
t = bg.read_text()
t = re.sub(r'versionCode\s+\d+', 'versionCode %d' % int(cfg.get('versionCode', 1)), t)
t = re.sub(r'versionName\s+"[^"]*"', 'versionName "%s"' % cfg.get('version', '1.0.0'), t)
bg.write_text(t)

# ---------- 5. Manifest ----------
P = {
 'camera': ['CAMERA'], 'mic': ['RECORD_AUDIO', 'MODIFY_AUDIO_SETTINGS'],
 'gps': ['ACCESS_FINE_LOCATION', 'ACCESS_COARSE_LOCATION'], 'location': ['ACCESS_COARSE_LOCATION'],
 'notif': ['POST_NOTIFICATIONS'], 'reminder': ['POST_NOTIFICATIONS', 'RECEIVE_BOOT_COMPLETED', 'VIBRATE'],
 'alarm': ['SCHEDULE_EXACT_ALARM', 'USE_EXACT_ALARM'], 'storage': ['READ_EXTERNAL_STORAGE', 'READ_MEDIA_IMAGES', 'READ_MEDIA_VIDEO', 'READ_MEDIA_AUDIO'],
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
s = s.replace('</manifest>', ''.join(lines) + '</manifest>')
ori = {'portrait': 'portrait', 'landscape': 'landscape', 'auto': 'unspecified'}.get(cfg.get('orientation', 'auto'), 'unspecified')
s = s.replace('<activity', '<activity android:screenOrientation="%s"' % ori, 1)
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
RT = {'CAMERA', 'RECORD_AUDIO', 'ACCESS_FINE_LOCATION', 'ACCESS_COARSE_LOCATION', 'POST_NOTIFICATIONS', 'READ_EXTERNAL_STORAGE', 'READ_MEDIA_IMAGES', 'READ_MEDIA_VIDEO', 'READ_MEDIA_AUDIO', 'READ_CALENDAR', 'WRITE_CALENDAR', 'CALL_PHONE', 'READ_PHONE_STATE', 'READ_CONTACTS', 'WRITE_CONTACTS', 'READ_SMS', 'SEND_SMS', 'RECEIVE_SMS', 'READ_CALL_LOG'}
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

public class MainActivity extends BridgeActivity {
    static final String CH = "apk_main";
    static final boolean BG = {BG};
    static final boolean BGLOC = {BGLOC};
    static final boolean EXACT = {EXACT};
    static final boolean NOTIF = {NOTIF};
    static final boolean BATTERY = {BATTERY};
    static final String[] RT = new String[]{ {RT} };

    @Override
    protected void onCreate(Bundle b) {
        super.onCreate(b);
        getBridge().getWebView().addJavascriptInterface(new NativeBridge(), "ApkNative");
        // Xin quyền thông báo ngay khi mở app (Android 13+)
        if (NOTIF && Build.VERSION.SDK_INT >= 33
                && checkSelfPermission("android.permission.POST_NOTIFICATIONS") != PackageManager.PERMISSION_GRANTED) {
            requestPermissions(new String[]{"android.permission.POST_NOTIFICATIONS"}, 103);
        }
    }

    static boolean applies(String p) {
        int sdk = Build.VERSION.SDK_INT;
        if (p.endsWith("POST_NOTIFICATIONS")) return sdk >= 33;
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

    void openIntent(Intent i) {
        try {
            startActivity(i);
        } catch (Exception e) {
            startActivity(new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:" + getPackageName())));
        }
    }

    @Override
    public void onPause() {
        super.onPause();
        if (BG) {
            WebView wv = getBridge().getWebView();
            wv.onResume();
            wv.resumeTimers();
        }
    }

    @Override
    public void onDestroy() {
        stopService(new Intent(this, KeepService.class));
        super.onDestroy();
    }

    class NativeBridge {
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
        public void keepAlive(boolean on) {
            if (!BG) return;
            Intent i = new Intent(MainActivity.this, KeepService.class);
            if (on) {
                if (Build.VERSION.SDK_INT >= 26) MainActivity.this.startForegroundService(i);
                else MainActivity.this.startService(i);
            } else {
                MainActivity.this.stopService(i);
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

        @JavascriptInterface
        public void toast(String msg) {
            toastOnUi(msg);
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
    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        NotificationManager nm = (NotificationManager) getSystemService(NOTIFICATION_SERVICE);
        Notification.Builder nb;
        if (Build.VERSION.SDK_INT >= 26) {
            nm.createNotificationChannel(new NotificationChannel("apk_keep", "Phát nền", NotificationManager.IMPORTANCE_LOW));
            nb = new Notification.Builder(this, "apk_keep");
        } else {
            nb = new Notification.Builder(this);
        }
        nb.setSmallIcon(getApplicationInfo().icon).setContentTitle(getApplicationInfo().loadLabel(getPackageManager()).toString()).setContentText("Đang phát nội dung").setOngoing(true);
        Notification n = nb.build();
        if (Build.VERSION.SDK_INT >= 29) startForeground(7, n, ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK);
        else startForeground(7, n);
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
    mp.write_text(JAVA_MAIN.replace('{PKG}', pkg).replace('{RT}', ', '.join('"android.permission.%s"' % p for p in rt)).replace('{BG}', 'true' if BG else 'false').replace('{BGLOC}', 'true' if BGLOC else 'false').replace('{EXACT}', 'true' if EXACT else 'false').replace('{NOTIF}', 'true' if NOTIF else 'false').replace('{BATTERY}', 'true' if BATTERY else 'false'), 'utf-8')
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
