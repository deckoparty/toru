import type { FileEntry } from './bridge';

export type PreviewKind = 'image' | 'video' | 'slides' | 'web' | 'document' | 'hwp' | 'office' | 'pdf' | 'code' | 'unsupported';

/** Only automatically read recognized artifacts. Paths are session-relative, not tool input. */
export function previewKind(path: string): PreviewKind {
  const parts = path.split('/');
  if (/[\\:\0]/.test(path) || parts.some(p => !p || p === '..' || p.startsWith('.'))) return 'unsupported';
  const name = parts.at(-1)!;
  if (parts.some(p => /(?:^|[._-])(?:credentials?|secrets?|id_rsa|id_ed25519|private[-_]key|service[-_]account)(?:[._-]|$)/i.test(p))) return 'unsupported';
  if (/\.(png|jpe?g|webp|gif|svg)$/i.test(name)) return 'image';
  if (/\.(mp4|m4v|webm|mov)$/i.test(name)) return 'video';
  if (/\.pptx$/i.test(name)) return 'slides';
  if (/^~\$/.test(name)) return 'unsupported';
  if (/\.hwpx?$/i.test(name)) return 'hwp';
  if (/\.(docx|xlsx)$/i.test(name)) return 'office';
  if (/\.pdf$/i.test(name)) return 'pdf';
  if (/\.html?$/i.test(name)) return 'web';
  if (/\.(md|markdown)$/i.test(name)) return 'document';
  if (/\.(?:[cm]?[jt]sx?|css|less|s[ac]ss|vue|svelte|astro|jsonc?|txt|csv|toml|ya?ml|xml|py|rb|rs|go|c|cpp|h|hpp|cs|java|kt|swift|dart|sql|lua|php|sh|ps1|r|exs?|hs|bat|scala|tex|mdx|graphql)$/i.test(name) || /^(Dockerfile|Makefile)$/i.test(name)) return 'code';
  return 'unsupported';
}

/** Include inputs to a local web page, but don't reload because the agent only sent a message. */
export function previewRevision(path: string, files: FileEntry[]): string {
  const web = previewKind(path) === 'web';
  return JSON.stringify(files
    .filter(f => !f.is_dir && (f.path === path || (web && /\.(?:css|m?js|png|jpe?g|webp|gif|svg)$/i.test(f.path))))
    .map(f => [f.path, f.modified, f.size]));
}

/** Local references only, resolved against the current page, never the app or host filesystem. */
export function pageAsset(page: string, source: string): string | undefined {
  const rel = source.trim().split(/[?#]/, 1)[0];
  if (!rel || /^(?:\/|[a-z]+:)/i.test(rel) || /[\\:\0]/.test(rel)) return;
  const parts = page.split('/').slice(0, -1);
  for (const part of rel.split('/')) {
    if (!part || part === '.') continue;
    if (part === '..') {
      if (!parts.length) return;
      parts.pop();
    } else parts.push(part);
  }
  const path = parts.join('/');
  if (previewKind(path) === 'image' || (previewKind(path) === 'code' && /\.css$/i.test(path))) return path;
}

export const previewHead = `<!doctype html><meta charset="utf-8"><meta name="referrer" content="no-referrer">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data:; font-src data:; base-uri 'none'; form-action 'none'">`;

/** Automatic previews are inert. Interactive apps run in the existing app browser instead. */
export async function localPage(html: string, page: string, files: FileEntry[], read: (path: string) => Promise<string>) {
  // A template is inert even before the sandbox takes over; detached documents can fetch images.
  const source = document.createElement('template');
  source.innerHTML = html;
  source.content.querySelectorAll('base,meta,script,iframe,frame,object,embed,link:not([rel~="stylesheet" i])').forEach(e => e.remove());
  source.content.querySelectorAll('[srcset],a,area').forEach(e => {
    e.removeAttribute('srcset');
    e.removeAttribute('href');
    e.removeAttribute('xlink:href');
    e.removeAttribute('ping');
  });
  const known = new Map(files.filter(f => !f.is_dir && !/^attachments\//i.test(f.path)).map(f => [f.path, f.size]));
  let remaining = 6 * 1024 * 1024;
  const resources = Array.from(source.content.querySelectorAll('link[href],img[src]')).slice(0, 48);
  await Promise.all(resources.map(async el => {
    const css = el.localName === 'link';
    const path = pageAsset(page, el.getAttribute(css ? 'href' : 'src') ?? '');
    if (!path || !known.has(path) || css !== /\.css$/i.test(path)) return;
    const size = known.get(path)!;
    if (size > remaining) return;
    remaining -= size;
    const body = await read(path).catch(() => '');
    if (css) {
      const style = document.createElement('style');
      style.textContent = body.replace(/<\/style/gi, '<\\/style');
      if (el.hasAttribute('media')) style.media = el.getAttribute('media')!;
      el.replaceWith(style);
    } else if (body.startsWith('data:image/')) el.setAttribute('src', body);
  }));
  return previewHead + source.innerHTML;
}

/** Single contiguous changed region after stripping the unchanged prefix and suffix. */
export function changedLines(before: string, after: string) {
  if (before === after) return;
  const a = before.split('\n'), b = after.split('\n');
  let start = 0, endA = a.length, endB = b.length;
  while (start < endA && start < endB && a[start] === b[start]) start++;
  while (endA > start && endB > start && a[endA - 1] === b[endB - 1]) { endA--; endB--; }
  return { start: Math.min(start, b.length - 1), end: Math.max(start + 1, endB) };
}
