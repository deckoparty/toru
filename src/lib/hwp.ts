/** HWP · HWPX 쪽을 SVG 그림으로 그린다. 렌더러(WASM)는 처음 열 때만 불러온다.
 * 결과는 <img> 로만 표시해서 문서 안의 스크립트나 외부 참조가 동작하지 않는다. */
export interface HwpPages { count: number; render: (page: number) => string }

let engine: Promise<typeof import('@rhwp/core')> | undefined;
function load() {
  return engine ??= (async () => {
    const [core, { default: wasm }] = await Promise.all([import('@rhwp/core'), import('@rhwp/core/rhwp_bg.wasm?url')]);
    const context = document.createElement('canvas').getContext('2d')!;
    Object.assign(globalThis, { measureTextWidth: (font: string, text: string) => {
      context.font = font;
      return context.measureText(text).width;
    } });
    await core.default({ module_or_path: wasm });
    return core;
  })().catch(error => { engine = undefined; throw error; });
}

const MAX_PAGES = 200;

export async function readHwp(bytes: Uint8Array): Promise<HwpPages> {
  const { HwpDocument } = await load();
  const doc = new HwpDocument(bytes);
  const count = Math.min(doc.pageCount(), MAX_PAGES);
  if (!count) throw new Error('표시할 쪽이 없습니다.');
  // 긴 문서도 바로 열리도록 보는 쪽만 그린다. 문서 메모리는 화면이 버려지면 wasm-bindgen 이 회수한다.
  const pages: string[] = [];
  return { count, render: page => pages[page] ??= 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(doc.renderPageSvg(page)) };
}
