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

# ---------- 6b. Màn hình chờ hệ thống (hiện ngay khi mở app, trước WebView) ----------
spl0 = cfg.get('splash', {})
if spl0.get('on'):
    RES = A / 'app' / 'src' / 'main' / 'res'
    (RES / 'drawable').mkdir(parents=True, exist_ok=True)
    (RES / 'drawable' / 'apk_clear.xml').write_text('<?xml version="1.0" encoding="utf-8"?>\n<shape xmlns:android="http://schemas.android.com/apk/res/android" android:shape="rectangle"><solid android:color="#00000000"/><size android:width="1dp" android:height="1dp"/></shape>\n', encoding='utf-8')
    icon_ref = '@drawable/apk_clear'
    if spl0.get('type') == 'image' and (B / 'splash.png').exists():
        shutil.copy(B / 'splash.png', RES / 'drawable' / 'apk_splash_img.png')
        icon_ref = '@drawable/apk_splash_img'
    sf6 = RES / 'values' / 'styles.xml'
    t6 = sf6.read_text()
    bgc = spl0.get('light') or '#1b1d2a'
    if 'windowBackground' not in t6 and 'windowSplashScreenBackground' not in t6:
        extra = ('<item name="android:windowBackground">%s</item>'
                 '<item name="android:windowSplashScreenBackground">%s</item>'
                 '<item name="android:windowSplashScreenAnimatedIcon">%s</item>') % (bgc, bgc, icon_ref)
        t6b = re.sub(r'(<style name="AppTheme\.NoActionBar"[^>]*>)', lambda m: m.group(1) + extra, t6, count=1)
        if t6b == t6: print('WARN: khong tim thay style AppTheme.NoActionBar (man hinh cho)')
        sf6.write_text(t6b)

# ---------- 7. Icon ----------
icon = B / 'icon.png'
if icon.exists():
    try:
        import PIL  # noqa: F401
    except ImportError:
        sh('python3 -m pip install --quiet pillow || python3 -m pip install --quiet --break-system-packages pillow || python3 -m pip install --quiet --user --break-system-packages pillow')
        import importlib, site
        importlib.invalidate_caches()
        sys.path.append(site.getusersitepackages())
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
