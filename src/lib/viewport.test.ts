import { describe, expect, it } from 'vitest';
import { fitViewport, parseViewport, viewportSize } from './viewport';

describe('viewport', () => {
  it('fills the panel by default and ignores broken saved values', () => {
    for (const raw of [null, '{', '{"device":"nope"}']) expect(viewportSize(parseViewport(raw))).toBeUndefined();
  });
  it('rotates a device and bounds a custom size', () => {
    expect(viewportSize(parseViewport('{"device":"iphone","rotated":true}'))).toEqual({ width: 852, height: 393 });
    expect(viewportSize(parseViewport('{"device":"custom","width":10,"height":99999}'))).toEqual({ width: 240, height: 3840 });
  });
  it('shrinks and centres a screen without enlarging it', () => {
    expect(fitViewport({ width: 500, height: 400 }, { width: 400, height: 800 })).toEqual({ scale: .5, width: 200, height: 400, x: 150, y: 0 });
    expect(fitViewport({ width: 900, height: 900 }, { width: 300, height: 600 }).scale).toBe(1);
  });
});
