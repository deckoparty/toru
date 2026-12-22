// Only the public Google desktop registration belongs in the native binary.
// Never print a credential, parse error, or the contents of an artifact.
const { readFileSync, readdirSync } = require('node:fs');
const { join } = require('node:path');

function fail(message) {
  console.error(message);
  process.exit(1);
}

const raw = process.env.TORU_BUNDLED_GOOGLE_DESKTOP;
let client;
try {
  client = JSON.parse(raw).installed;
} catch {
  fail('Missing or malformed Google desktop registration.');
}
if (!client || typeof client.client_id !== 'string' || typeof client.client_secret !== 'string' ||
    !/^[a-z0-9-]+\.apps\.googleusercontent\.com$/.test(client.client_id) ||
    !/^[A-Za-z0-9_-]+$/.test(client.client_secret) ||
    raw !== JSON.stringify({ installed: { client_id: client.client_id, client_secret: client.client_secret } })) {
  fail('Only the two fields of a desktop registration are allowed.');
}
if (process.argv.includes('--built')) {
  const dir = 'src-tauri/target/release';
  const exe = readdirSync(dir).filter(name => name.endsWith('.exe'));
  if (exe.length !== 1 || !readFileSync(join(dir, exe[0])).includes(raw)) {
    fail('Google desktop registration missing from the built Windows application.');
  }
  for (const entry of readdirSync('dist', { recursive: true, withFileTypes: true })) {
    if (!entry.isFile()) continue;
    const asset = readFileSync(join(entry.parentPath, entry.name));
    if (asset.includes(client.client_id) || asset.includes(client.client_secret)) {
      fail('The frontend must not contain Google desktop registration values.');
    }
  }
}
