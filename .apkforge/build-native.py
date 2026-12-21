#!/usr/bin/env python3
import json, os, re, shutil, stat, subprocess, sys, zipfile
from pathlib import Path, PurePosixPath

if len(sys.argv) < 2:
    raise SystemExit('Missing build id')
bid = re.sub(r'[^a-zA-Z0-9_-]', '', sys.argv[1])
base = Path('builds-native') / bid
archive = base / 'project.zip'
meta_file = base / 'config.json'
if not archive.is_file() or not meta_file.is_file():
    raise SystemExit('Native project ZIP or config.json is missing')
meta = json.loads(meta_file.read_text('utf-8'))
work = Path('native-work')
shutil.rmtree(work, ignore_errors=True)
work.mkdir(parents=True, exist_ok=True)

with zipfile.ZipFile(archive) as zf:
    infos = zf.infolist()
    if not infos or len(infos) > 10000:
        raise SystemExit('ZIP has no entries or too many entries')
    total = 0
    for info in infos:
        name = info.filename.replace('\\', '/')
        path = PurePosixPath(name)
        if path.is_absolute() or '..' in path.parts or not name:
            raise SystemExit('Unsafe path in ZIP: ' + name)
        mode = (info.external_attr >> 16) & 0xFFFF
        if stat.S_ISLNK(mode):
            raise SystemExit('Symbolic links are not allowed in uploaded ZIP')
        total += info.file_size
        if total > 700 * 1024 * 1024:
            raise SystemExit('Uncompressed ZIP exceeds 700 MB')
    names = {i.filename.replace('\\', '/') for i in infos}
    settings = [n for n in names if n.endswith('/settings.gradle') or n.endswith('/settings.gradle.kts') or n in ('settings.gradle', 'settings.gradle.kts')]
    projects = []
    for setting in settings:
        prefix = setting.rsplit('/', 1)[0] + '/' if '/' in setting else ''
        has_build = (prefix + 'app/build.gradle' in names or prefix + 'app/build.gradle.kts' in names)
        has_manifest = prefix + 'app/src/main/AndroidManifest.xml' in names
        if has_build and has_manifest:
            projects.append(prefix)
    if len(projects) != 1:
        raise SystemExit('Could not identify one Android Gradle project (expected settings.gradle, app/build.gradle and AndroidManifest.xml)')
    project_prefix = projects[0]
    zf.extractall(work)

project = work / project_prefix
if not (project / 'settings.gradle').exists() and not (project / 'settings.gradle.kts').exists():
    raise SystemExit('Gradle settings file missing after extraction')
if not (project / 'app' / 'build.gradle').exists() and not (project / 'app' / 'build.gradle.kts').exists():
    raise SystemExit('app/build.gradle missing')

wrapper = project / 'gradlew'
if wrapper.is_file():
    wrapper.chmod(wrapper.stat().st_mode | 0o111)
    command = [str(wrapper.resolve()), '--no-daemon', '--stacktrace', '--console=plain', 'assembleDebug']
else:
    command = ['gradle', '--no-daemon', '--stacktrace', '--console=plain', 'assembleDebug']
print('Project root:', project, flush=True)
print('Build command:', ' '.join(command), flush=True)
env = os.environ.copy()
env.setdefault('ANDROID_HOME', env.get('ANDROID_SDK_ROOT', '/usr/local/lib/android/sdk'))
env.setdefault('ANDROID_SDK_ROOT', env['ANDROID_HOME'])
subprocess.run(command, cwd=project, env=env, check=True)

apks = sorted(p for p in project.rglob('*.apk') if 'outputs/apk/debug' in p.as_posix())
if not apks:
    raise SystemExit('Gradle finished but no debug APK was found under app/build/outputs/apk/debug')
output = Path('out')
output.mkdir(exist_ok=True)
name = re.sub(r'[^A-Za-z0-9._-]+', '_', str(meta.get('outputName', 'android-app'))).strip('._') or 'android-app'
target = output / (name[:48] + '-debug.apk')
shutil.copy2(apks[0], target)
print('APK_READY:', target, target.stat().st_size, 'bytes', flush=True)
