// Runs under the worker's Node, not in a webview. One command per invocation.
// Connect only to Toru's existing local profile. Never launch, pick a fallback
// page or close the browser: a login handoff may outlive this process.
const { createConnection } = require('node:net');

async function target(chromium, port, id) {
  if (!/^\d{1,5}$/.test(port) || Number(port) < 1 || Number(port) > 65535 ||
      !/^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(id)) throw new Error('잘못된 브라우저 대상입니다.');
  const browser = await chromium.connectOverCDP(`http://127.0.0.1:${port}`, { timeout: 10000 });
  const pages = browser.contexts().flatMap(context => context.pages());
  const markers = await Promise.all(pages.map(page => page.evaluate('window.__toruPage').catch(() => null)));
  if (markers.filter(marker => marker === id).length !== 1) throw new Error('지정된 탭을 확인할 수 없습니다.');
  const page = pages[markers.indexOf(id)];
  page.setDefaultTimeout(15000);
  return page;
}

async function execute(page, action, arg, value) {
  switch (action) {
    case 'open': {
      const url = new URL(arg);
      if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.hostname === 'tauri.localhost') {
        throw new Error('열 수 없는 주소입니다.');
      }
      await page.goto(url.href, { waitUntil: 'domcontentloaded' });
      break;
    }
    case 'back': await page.goBack(); break;
    case 'forward': await page.goForward(); break;
    case 'reload': await page.reload(); break;
    case 'click': await page.locator(arg).click(); break;
    case 'fill': await page.locator(arg).fill(value); break;
    case 'press': await page.keyboard.press(arg); break;
    case 'screenshot': await page.screenshot({ path: arg }); break;
    case 'snapshot': return page.locator('body').ariaSnapshot();
    case 'title': break;
    default: throw new Error('지원하지 않는 브라우저 명령입니다.');
  }
  return page.title();
}

function endpoint(pipe = process.env.TORU_BROWSER_PIPE, connect = createConnection) {
  if (!/^\\\\\.\\pipe\\toru-browser-[a-f0-9-]{36}$/.test(pipe)) {
    return Promise.reject(new Error('이 작업에는 브라우저 연결이 없습니다.'));
  }
  return new Promise((resolve, reject) => {
    const socket = connect(pipe);
    let line = '';
    socket.setTimeout(20000, () => socket.destroy(new Error('브라우저 준비 시간 초과')));
    socket.on('error', reject);
    socket.once('close', () => reject(new Error('브라우저 연결이 종료됐습니다.')));
    socket.on('data', chunk => {
      line += chunk;
      if (line.length > 48) return socket.destroy(new Error('잘못된 브라우저 응답'));
      if (!line.endsWith('\n')) return;
      socket.end('1');
      resolve(line.trim().split(' '));
    });
  });
}

async function currentPage() {
  // Never import modules from the user's working directory.
  const { chromium } = require('./browser-runtime/playwright-core');
  const [port, id] = await endpoint();
  return target(chromium, port, id);
}

async function main([action, arg, value]) {
  return execute(await currentPage(), action, arg, value);
}
if (require.main === module) {
  main(process.argv.slice(2)).then(
    result => process.stdout.write(result + '\n', () => process.exit(0)),
    error => process.stderr.write((error.code === 'MODULE_NOT_FOUND' ? 'playwright-core가 필요합니다.' : '브라우저 명령에 실패했습니다.') + '\n', () => process.exit(1)),
  );
}
module.exports = { target, execute, currentPage, endpoint };
