// Run only on a disposable hosted Windows runner. No Google requests, credentials
// or real email accounts. Never log a login link, an OAuth redirect or page text.
const { chromium } = require('playwright-core');
const { spawn, execFileSync } = require('node:child_process');
const { once } = require('node:events');
const net = require('node:net');
const fs = require('node:fs');
const path = require('node:path');

function check(ok) {
  if (!ok) throw new Error('Mail acceptance check failed');
}

function oneFile(dir, suffix) {
  const matches = fs.readdirSync(dir).filter(name => name.toLowerCase().endsWith(suffix));
  check(matches.length === 1);
  return path.resolve(dir, matches[0]);
}

// WebView2 does not reliably create Chromium's DevToolsActivePort file on Windows.
// Start this isolated instance on an unused loopback port, then attach when its
// profile is initialized. Never attach to another browser or a user profile.
async function freePort() {
  const server = net.createServer().listen(0, '127.0.0.1');
  await once(server, 'listening');
  const { port } = server.address();
  await new Promise(resolve => server.close(resolve));
  return port;
}

function watchBrowser(profile, port, signal) {
  const origin = 'http://127.0.0.1:' + port;
  return new Promise((resolve, reject) => {
    let checking = false;
    let activity = false;
    let versionAvailable = false;
    let result = 'no activity';
    async function onActivity() {
      if (checking || signal.aborted) return;
      checking = true;
      try {
        const response = await fetch(origin + '/json/version', { signal, redirect: 'error' });
        result = 'HTTP ' + response.status;
        const version = await response.json();
        versionAvailable = true;
        if (!version.webSocketDebuggerUrl?.startsWith('ws://127.0.0.1:' + port + '/devtools/browser/')) return;
        watcher.close();
        resolve(version.webSocketDebuggerUrl);
      } catch (err) { result = err.cause?.code || err.name; }
      finally { checking = false; }
    }
    const watcher = fs.watch(profile, { recursive: true, signal }, (event, file) => {
      if (!activity) console.log("WebView2 activity detected");
      activity = true;
      void onActivity();
    });
    watcher.on('error', reject);
    signal.addEventListener('abort', () => {
      console.error('Last diagnostic:', result);
      console.error('WebView2 diagnostic: profile activity=%s, version available=%s', activity, versionAvailable);
      reject(new Error('WebView2 timed out'));
    }, { once: true });
  });
}

let stage = 'clean Windows runner';
async function checkInstalled() {
  check(process.platform === 'win32' && process.env.GITHUB_ACTIONS === 'true' && process.env.RUNNER_ENVIRONMENT === 'github-hosted');
  check(!fs.existsSync(path.join(process.env.APPDATA, 'com.chaering.claudeoffice', 'oauth', 'google-desktop.json')));
  const dir = fs.mkdtempSync(path.join(process.env.RUNNER_TEMP, 'toru-mail-'));
  const install = path.join(dir, 'app');
  const profile = path.join(dir, 'webview');
  fs.mkdirSync(profile);
  stage = 'silent installation';
  const installer = oneFile('src-tauri/target/release/bundle/nsis', 'x64-setup.exe');
  execFileSync(installer, ['/S', '/D=' + install], { stdio: 'ignore', timeout: 180000, windowsVerbatimArguments: true });
  const exe = oneFile(install, 'claude-office.exe');
  stage = 'installed WebView2 launch';
  const port = await freePort();
  const env = { ...process.env, WEBVIEW2_USER_DATA_FOLDER: profile,
    WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: '--remote-debugging-port=' + port };
  delete env.TORU_GOOGLE_CLIENT_ID;
  delete env.TORU_GOOGLE_CLIENT_SECRET;
  delete env.TORU_BUNDLED_GOOGLE_DESKTOP;
  const signal = AbortSignal.timeout(60000);
  const endpoint = watchBrowser(profile, port, signal);
  const app = spawn(exe, [], { env, stdio: 'ignore', cwd: install });
  console.log("Installed process started");
  let browser;
  try {
    const ws = await Promise.race([endpoint, once(app, 'exit').then(() => { throw new Error('Unexpected exit'); })]);
    stage = 'WebView2 connection';
    browser = await chromium.connectOverCDP(ws, { timeout: 30000 });
    stage = 'WebView2 page';
    const context = browser.contexts()[0];
    const page = context.pages()[0] ?? await context.waitForEvent('page', { timeout: 30000 });
    page.setDefaultTimeout(20000);
    const button = name => page.getByRole('button', { name, exact: true });
    stage = 'open toolbox and mail';
    await button('도구 상자').click();
    await button('메일').click();
    const login = button('Google로 로그인');
    stage = 'start without a settings file';
    await login.click();
    const input = page.getByLabel('일회용 로그인 주소', { exact: false });
    const start = await input.inputValue();
    check(/^http:\/\/127\.0\.0\.1:\d+\/start\/[A-Za-z0-9_-]{43}$/.test(start));
    if (process.env.TORU_BASELINE === '1') {
      console.log('Previous release: login request ready');
      return;
    }
    stage = 'drag data';
    check(await button('로그인 주소 복사 또는 끌기').evaluate((button, link) => {
      const data = new DataTransfer();
      button.dispatchEvent(new DragEvent('dragstart', { dataTransfer: data, bubbles: true }));
      return button.draggable && data.getData('text/uri-list') === link && data.getData('text/plain') === link;
    }, start));
    stage = 'loopback redirect and PKCE';
    const reply = await fetch(start, { redirect: 'manual', signal: AbortSignal.timeout(8000) });
    check(reply.status === 302);
    const auth = new URL(reply.headers.get('location'));
    const query = auth.searchParams;
    check(auth.origin === 'https://accounts.google.com' && auth.pathname === '/o/oauth2/v2/auth');
    check(query.get('code_challenge_method') === 'S256' && query.get('code_challenge')?.length === 43);
    check(!query.has('client_secret') && !query.has('code_verifier') && query.get('state')?.length === 43);
    const callback = new URL(query.get('redirect_uri'));
    check(callback.href === new URL('/oauth2/callback', start).href);
    stage = 'deny and retry';
    callback.searchParams.set('state', query.get('state'));
    callback.searchParams.set('error', 'access_denied');
    const denied = await fetch(callback, { redirect: 'manual', signal: AbortSignal.timeout(8000) });
    check(denied.ok && (await denied.text()).includes('취소'));
    await page.getByRole('alert').filter({ hasText: '로그인을 취소' }).waitFor();
    await login.click();
    check((await input.inputValue()) !== start);
    await button('로그인 취소').click();
    await login.waitFor();
    console.log('Installed Toru: clean Gmail start, drag payload, PKCE, denial, retry and cancellation passed.');
  } catch (err) {
    const diagnostic = `
      $app = Get-Process -Id ${app.pid} -ErrorAction SilentlyContinue
      $view = @(Get-CimInstance Win32_Process -Filter "ParentProcessId=${app.pid} AND Name='msedgewebview2.exe'")
      $flag = @($view | Where-Object CommandLine -match '--remote-debugging-port=${port}').Count
      Write-Output "app status: visible=$($app.MainWindowHandle -ne 0) responding=$($app.Responding) webviews=$($view.Count) flag=$flag"
    `;
    console.log(execFileSync('pwsh', ['-NoProfile', '-Command', diagnostic], { encoding: 'utf8' }).trim());
    throw err;
  } finally {
    if (browser) await browser.close().catch(() => {});
    if (app.exitCode === null) app.kill();
  }
}

checkInstalled().catch(() => {
  console.error('Installed Toru check failed at: ' + stage);
  process.exitCode = 1;
});
