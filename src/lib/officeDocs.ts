import { unzipSync, type Unzipped } from 'fflate';

// DOCX · XLSX 를 읽기 전용 HTML 로 바꾼다. 매크로 · 수식 · 외부 참조는 실행하거나 따라가지 않는다.
const MB = 1024 * 1024;
const MAX_ROWS = 500, MAX_COLUMNS = 50, MAX_BLOCKS = 3000;
const invalid = () => new Error('문서 내용을 표시할 수 없습니다.');

function unzip(bytes: Uint8Array, wanted: RegExp) {
  if (bytes.length > 25 * MB) throw invalid();
  let count = 0, expanded = 0;
  return unzipSync(bytes, {
    filter({ name, originalSize }) {
      if (++count > 4096) throw invalid();
      if (!wanted.test(name)) return false;
      expanded += originalSize;
      if (originalSize > 8 * MB || expanded > 48 * MB) throw invalid();
      return true;
    },
  });
}

function parse(bytes: Uint8Array | undefined): Document {
  if (!bytes) throw invalid();
  const source = new TextDecoder().decode(bytes);
  if (/<!DOCTYPE|<!ENTITY/i.test(source)) throw invalid();
  const doc = new DOMParser().parseFromString(source, 'application/xml');
  if (doc.getElementsByTagName('parsererror').length) throw invalid();
  return doc;
}

const all = (el: Element | Document, tag: string) => Array.from(el.getElementsByTagNameNS('*', tag));
const children = (el: Element | undefined, tag: string) => el ? Array.from(el.children).filter(c => c.localName === tag) : [];
const attr = (el: Element | undefined, name: string) =>
  el ? Array.from(el.attributes).find(a => a.name === name || a.localName === name)?.value : undefined;
const escape = (text: string) => text.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

function relations(files: Unzipped, path: string) {
  const map = new Map<string, string>();
  if (files[path]) for (const rel of all(parse(files[path]), 'Relationship')) {
    if (attr(rel, 'TargetMode') !== 'External') map.set(attr(rel, 'Id') ?? '', attr(rel, 'Target') ?? '');
  }
  return map;
}

function image(files: Unzipped, path: string) {
  const type = /\.(png|jpe?g|gif|webp)$/i.exec(path)?.[1].toLowerCase();
  const bytes = files[path];
  if (!type || !bytes) return '';
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return `<img alt="" src="data:image/${type === 'jpg' ? 'jpeg' : type};base64,${btoa(binary)}">`;
}

export function docxHtml(bytes: Uint8Array): string {
  const files = unzip(bytes, /^word\/(?:document\.xml|_rels\/document\.xml\.rels|media\/[\w.-]+)$/);
  const rels = relations(files, 'word/_rels/document.xml.rels');
  const body = all(parse(files['word/document.xml']), 'body')[0];
  let blocks = 0;

  const run = (r: Element) => {
    let text = Array.from(r.children).map(c =>
      c.localName === 't' ? escape(c.textContent ?? '')
        : c.localName === 'tab' ? '&emsp;'
          : c.localName === 'br' ? '<br>'
            : all(c, 'blip').map(b => image(files, 'word/' + rels.get(attr(b, 'embed') ?? ''))).join('')).join('');
    const style = children(r, 'rPr')[0];
    const on = (tag: string) => { const el = children(style, tag)[0]; return !!el && !['0', 'false', 'none'].includes(attr(el, 'val') ?? ''); };
    if (text && on('b')) text = `<strong>${text}</strong>`;
    if (text && on('i')) text = `<em>${text}</em>`;
    if (text && on('u')) text = `<u>${text}</u>`;
    return text;
  };
  const paragraph = (p: Element) => {
    const props = children(p, 'pPr')[0];
    // 한글판 Word 의 제목 스타일 ID 는 숫자만 쓴다.
    const level = /^(?:heading)?([1-6])$/i.exec(attr(children(props, 'pStyle')[0], 'val') ?? '')?.[1];
    const align = attr(children(props, 'jc')[0], 'val');
    const list = children(props, 'numPr').length ? '• ' : '';
    const tag = level ? 'h' + level : 'p';
    const style = align === 'center' || align === 'right' ? ` style="text-align:${align}"` : '';
    return `<${tag}${style}>${list}${all(p, 'r').map(run).join('') || '<br>'}</${tag}>`;
  };
  const block = (el: Element): string => {
    if (++blocks > MAX_BLOCKS) return '';
    if (el.localName === 'p') return paragraph(el);
    if (el.localName === 'tbl') return '<table>' + children(el, 'tr').map(row => '<tr>' + children(row, 'tc').map(cell => {
      const span = Number(attr(children(children(cell, 'tcPr')[0], 'gridSpan')[0], 'val')) || 1;
      return `<td colspan="${Math.min(span, MAX_COLUMNS)}">${Array.from(cell.children).map(block).join('')}</td>`;
    }).join('') + '</tr>').join('') + '</table>';
    if (el.localName === 'sdt') return children(children(el, 'sdtContent')[0] && el, 'sdtContent').flatMap(c => Array.from(c.children)).map(block).join('');
    return '';
  };
  if (!body) throw invalid();
  const html = Array.from(body.children).map(block).join('');
  return html + (blocks > MAX_BLOCKS ? '<p><em>문서가 길어 앞부분만 표시합니다.</em></p>' : '');
}

const columnIndex = (ref: string) => [...(/^[A-Z]+/.exec(ref)?.[0] ?? '')].reduce((n, c) => n * 26 + c.charCodeAt(0) - 64, 0) - 1;

/** 날짜 서식 셀의 일련번호를 읽을 수 있는 날짜로 바꾼다. */
function dateText(serial: number) {
  const iso = new Date(Math.round((serial - 25569) * 86_400_000)).toISOString();
  const time = iso.slice(11, 16);
  return serial < 1 ? time : iso.slice(0, 10) + (time === '00:00' ? '' : ' ' + time);
}

function dateStyles(files: Unzipped) {
  if (!files['xl/styles.xml']) return new Set<number>();
  const doc = parse(files['xl/styles.xml']);
  const custom = new Set(all(doc, 'numFmt')
    .filter(f => /[ymdh]/i.test((attr(f, 'formatCode') ?? '').replace(/"[^"]*"|\[[^\]]*\]|\\./g, '')))
    .map(f => Number(attr(f, 'numFmtId'))));
  const formats = all(doc, 'cellXfs')[0];
  return new Set(children(formats, 'xf').flatMap((xf, index) => {
    const id = Number(attr(xf, 'numFmtId'));
    return (id >= 14 && id <= 22) || (id >= 45 && id <= 47) || custom.has(id) ? [index] : [];
  }));
}

export function xlsxHtml(bytes: Uint8Array): string {
  const files = unzip(bytes, /^xl\/(?:workbook\.xml|_rels\/workbook\.xml\.rels|sharedStrings\.xml|styles\.xml|worksheets\/[\w.-]+\.xml)$/);
  const rels = relations(files, 'xl/_rels/workbook.xml.rels');
  // 윗주(rPh)는 셀 값에 넣지 않는다.
  const textOf = (el: Element) => all(el, 't').filter(t => t.parentElement?.localName !== 'rPh').map(t => t.textContent).join('');
  const shared = files['xl/sharedStrings.xml'] ? all(parse(files['xl/sharedStrings.xml']), 'si').map(textOf) : [];
  const dates = dateStyles(files);
  return all(parse(files['xl/workbook.xml']), 'sheet').slice(0, 20).map(sheet => {
    const target = rels.get(attr(sheet, 'id') ?? '') ?? '';
    const path = target.startsWith('/') ? target.slice(1) : 'xl/' + target;
    if (!files[path]) return '';
    const rows: string[][] = [];
    let width = 0, clipped = false;
    for (const row of all(parse(files[path]), 'row')) {
      const at = Number(attr(row, 'r') ?? rows.length + 1) - 1;
      if (at >= MAX_ROWS) { clipped = true; break; }
      const cells: string[] = [];
      for (const cell of children(row, 'c')) {
        const column = attr(cell, 'r') ? columnIndex(attr(cell, 'r')!) : cells.length;
        if (column >= MAX_COLUMNS) { clipped = true; continue; }
        const type = attr(cell, 't'), value = children(cell, 'v')[0]?.textContent ?? '';
        cells[column] = type === 's' ? shared[Number(value)] ?? ''
          : type === 'inlineStr' ? textOf(cell)
            : type === 'b' ? (value === '1' ? 'TRUE' : 'FALSE')
              : !type && value && dates.has(Number(attr(cell, 's'))) ? dateText(Number(value))
                : value;
        width = Math.max(width, column + 1);
      }
      rows[at] = cells;
    }
    const table = Array.from(rows, row => '<tr>' + Array.from({ length: width }, (_, i) => `<td>${escape(row?.[i] ?? '')}</td>`).join('') + '</tr>').join('');
    return `<h2>${escape(attr(sheet, 'name') ?? '')}</h2>` + (width ? `<table>${table}</table>` : '<p>빈 시트</p>')
      + (clipped ? `<p><em>${MAX_ROWS}행 · ${MAX_COLUMNS}열까지만 표시합니다.</em></p>` : '');
  }).join('');
}
