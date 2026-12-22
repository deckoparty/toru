// Hosted, disposable Windows runner only. Exercise the installed release via
// Windows UI Automation. Never print an OAuth URL, a page dump or a grant.
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

function oneFile(dir, suffix) {
  const matches = fs.readdirSync(dir).filter(name => name.toLowerCase().endsWith(suffix));
  if (matches.length !== 1) throw new Error('Expected one match: ' + suffix);
  return path.resolve(dir, matches[0]);
}

if (process.platform !== 'win32' || process.env.GITHUB_ACTIONS !== 'true' || process.env.RUNNER_ENVIRONMENT !== 'github-hosted') {
  throw new Error('This check requires a disposable hosted Windows runner');
}
if (fs.existsSync(path.join(process.env.APPDATA, 'com.chaering.claudeoffice', 'oauth', 'google-desktop.json'))) {
  throw new Error('Expected a fresh app profile');
}
const dir = fs.mkdtempSync(path.join(process.env.RUNNER_TEMP, 'toru-mail-'));
const install = path.join(dir, 'app');
const installer = oneFile('src-tauri/target/release/bundle/nsis', 'x64-setup.exe');
execFileSync(installer, ['/S', '/D=' + install], { stdio: 'ignore', timeout: 180000, windowsVerbatimArguments: true });
const exe = oneFile(install, 'claude-office.exe');
const env = { ...process.env, WEBVIEW2_USER_DATA_FOLDER: path.join(dir, 'webview'),
  WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: '--force-renderer-accessibility' };
delete env.TORU_GOOGLE_CLIENT_ID;
delete env.TORU_GOOGLE_CLIENT_SECRET;
delete env.TORU_BUNDLED_GOOGLE_DESKTOP;
execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-File', path.join(__dirname, 'installed-ui.ps1'), exe],
  { env, stdio: 'inherit', timeout: 150000 });
