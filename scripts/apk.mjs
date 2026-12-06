// npm run apk: the web build, packed into an Android APK (android/: one Activity, one WebView, no libraries).
//
// Needs a JDK 17+, Gradle 8.13+ (`gradle` on PATH, or GRADLE=/path/to/gradle) and the Android SDK with
// platforms;android-36 and build-tools;35.0.0 (ANDROID_HOME, or the usual install folders).
// Writes apk/vulgo.apk (debug-signed, for sideloading). `--no-build` reuses the current dist/.
import { execFileSync, spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, readdirSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const android = join(root, 'android');
const win = process.platform === 'win32';
const args = process.argv.slice(2);

function run(cmd, argv, env = process.env) {
  const r = spawnSync(cmd, argv, { stdio: 'inherit', cwd: root, env, shell: win });
  if (r.status !== 0) {
    console.error(`\n✗ ${cmd} ${argv.join(' ')} failed (${r.status ?? r.error?.message})`);
    process.exit(r.status || 1);
  }
}

function out(cmd, argv) {
  try {
    return execFileSync(cmd, argv, { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], shell: win }).trim();
  } catch {
    return '';
  }
}

const home = homedir();
const sdk = [
  process.env.ANDROID_HOME,
  process.env.ANDROID_SDK_ROOT,
  join(home, 'Android', 'Sdk'), // Android Studio on Linux
  join(home, 'Library', 'Android', 'sdk'), // macOS
  process.env.LOCALAPPDATA && join(process.env.LOCALAPPDATA, 'Android', 'Sdk'), // Windows
  join(home, 'android-sdk'),
].find((p) => p && existsSync(join(p, 'platforms')));
if (!sdk) {
  console.error('✗ No Android SDK found. Install platforms;android-36 + build-tools;35.0.0 and set ANDROID_HOME.');
  process.exit(1);
}

const gradle = process.env.GRADLE
  || (out(win ? 'where' : 'which', ['gradle']).split(/\r?\n/)[0])
  || ['/opt/gradle/bin/gradle', '/usr/local/bin/gradle'].find((p) => existsSync(p));
if (!gradle) {
  console.error('✗ No Gradle found. Install Gradle 8.13+ or set GRADLE=/path/to/gradle.');
  process.exit(1);
}

if (!args.includes('--no-build')) run('npm', ['run', 'build']);
if (!existsSync(join(root, 'dist', 'index.html'))) {
  console.error('✗ dist/index.html is missing: run npm run build first.');
  process.exit(1);
}

// The commit count only grows on the main line, so each new APK installs over the last one.
const count = out('git', ['rev-list', '--count', 'HEAD']) || '1';
const sha = out('git', ['rev-parse', '--short', 'HEAD']);
run(gradle, ['-p', android, '--console=plain', 'assembleDebug', `-PvulgoVersionCode=${count}`,
  `-PvulgoVersionSuffix=${sha ? `+${sha}` : ''}`], { ...process.env, ANDROID_HOME: sdk });

const outDir = join(android, 'build', 'outputs', 'apk', 'debug');
const built = readdirSync(outDir).find((f) => f.endsWith('.apk'));
if (!built) {
  console.error(`✗ Gradle finished but no APK is in ${outDir}`);
  process.exit(1);
}
mkdirSync(join(root, 'apk'), { recursive: true });
const dest = join(root, 'apk', 'vulgo.apk');
copyFileSync(join(outDir, built), dest);
const mb = (statSync(dest).size / 1048576).toFixed(1);
console.log(`\n✓ ${dest} (${mb} MB, versionCode ${count}${sha ? `, ${sha}` : ''})`);
