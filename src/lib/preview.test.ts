import { describe, expect, it } from 'vitest';
import { strToU8, zipSync } from 'fflate';
import { changedLines, pageAsset, previewKind, previewRevision } from './preview';
import { changedPage, extractDeck, readDeck, type Deck } from './slides';

describe('stage preview routing', () => {
  it.each([
    ['src/app.tsx', 'code'], ['main.rs', 'code'], ['docs/안내.md', 'document'], ['site/index.htm', 'web'],
    ['output/photo.JPEG', 'image'], ['output/live.svg', 'image'], ['output/show.PPTX', 'slides'],
    ['show.ppt', 'unsupported'], ['program.exe', 'unsupported'], ['../app.ts', 'unsupported'],
    ['.env.local', 'unsupported'], ['keys/.config/plan.md', 'unsupported'], ['C:\\etc\\note.txt', 'unsupported'],
    ['service-account.json', 'unsupported'], ['private_key.txt', 'unsupported'], ['secrets/data.txt', 'unsupported'],
    ['output/clip.mp4', 'video'], ['a.webm', 'video'],
  ])('%s → %s', (path, kind) => expect(previewKind(path)).toBe(kind));

  it('refreshes a page on stylesheet and image updates without invalidating another code file', () => {
    const file = (path: string, modified = 1) => ({ path, is_dir: false, size: 25, modified });
    const initial = [file('index.html'), file('app.css'), file('photo.webp'), file('src/main.rs')];
    const updated = [file('index.html'), file('app.css',2), file('photo.webp',2), file('src/main.rs')];
    expect(previewRevision('index.html', initial)).not.toEqual(previewRevision('index.html', updated));
    expect(previewRevision('src/main.rs', initial)).toEqual(previewRevision('src/main.rs', updated));
  });

  it('only permits session-relative stylesheet and image references', () => {
    expect(pageAsset('web/index.html', '../img/logo.png?rev=3')).toBe('img/logo.png');
    expect(pageAsset('web/index.html', './theme.css#dark')).toBe('web/theme.css');
    for (const unsafe of ['https://example.org/test.css', '//example.org/photo.png', '../../app.css', 'data:image/png', 'app.js', 'C:/app.css', '.secret/theme.css', 'private-key.png']) {
      expect(pageAsset('web/index.html', unsafe)).toBeUndefined();
    }
  });

  it('locates edits without marking unchanged lines as active', () => {
    expect(changedLines('A\nB\nC','A\nB\nC')).toBeUndefined();
    expect(changedLines('A\nB\nC','A\nX\nY\nC')).toEqual({ start: 1, end: 3 });
    expect(changedLines('A\nB\nC','A\nC')).toEqual({ start: 1, end: 2 });
  });
});

describe('PPTX stage', () => {
  const presentation = { 'ppt/presentation.xml': strToU8('<p/>') };

  it('only inflates local slide, theme, relationships and raster media parts', () => {
    const archive = zipSync({
      ...presentation,
      'ppt/slides/slide2.xml': strToU8('<slide/>'),
      'ppt/media/image1.png': new Uint8Array([1,2]),
      'ppt/media/image2.svg': new Uint8Array(10),
      'ppt/notesSlides/notesSlide1.xml': strToU8('not part of the preview'),
      'ppt/vbaProject.bin': new Uint8Array(20),
      'ppt/media/../../outside.png': new Uint8Array(10),
    });
    expect(Object.keys(extractDeck(archive)).sort()).toEqual(['ppt/media/image1.png', 'ppt/presentation.xml', 'ppt/slides/slide2.xml']);
    expect(() => readDeck('data:image/png;base64,XA==')).toThrow();
  });

  it('rejects oversized compressed, expanded, and non-presentation data', () => {
    expect(() => extractDeck(new Uint8Array(25 * 1024 * 1024 + 1))).toThrow(/용량/);
    const expansion = zipSync({ ...presentation, 'ppt/slides/slide1.xml': new Uint8Array(2 * 1024 * 1024 + 1) });
    expect(() => extractDeck(expansion)).toThrow(/용량/);
    expect(() => extractDeck(zipSync({ 'file.xml': strToU8('') }))).toThrow();
  });

  it('follows the changed slide rather than returning to the cover', () => {
    const deck = (text: string): Deck => ({
      paths: ['first', 'second'], files: { first: strToU8('cover'), second: strToU8(text) },
      palette: new Map(), width: 1, height: 1,
    });
    expect(changedPage(deck('one'), deck('two'))).toBe(1);
    expect(changedPage(deck('two'), deck('two'))).toBeUndefined();
  });
});
