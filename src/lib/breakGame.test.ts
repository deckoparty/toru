import { describe, expect, it } from 'vitest';
import { FIELD, newGame, PLAYER, ROUND_MS, step, type Game, type ItemKind } from './breakGame';

const still = { dir: 0, target: null } as const;
/** 받기 직전 위치에 방울 하나를 둔 판 */
const above = (kind: ItemKind, extra: Partial<Game> = {}): Game => ({
  ...newGame(), wait: 1_000, items: [{ id: 1, kind, r: 12, x: FIELD.width / 2, y: FIELD.height - PLAYER.height - 13 }], ...extra,
});

describe('쉬는시간 게임', () => {
  it('방울은 1점, 금방울은 5점이다', () => {
    expect(step(above('drop'), 16, still)).toMatchObject({ score: 1, streak: 1, items: [] });
    expect(step(above('gold'), 16, still).score).toBe(5);
  });

  it('먹물은 3점을 깎되 0 아래로는 내려가지 않고 연속 기록을 끊는다', () => {
    expect(step(above('ink', { score: 7, streak: 4 }), 16, still)).toMatchObject({ score: 4, streak: 0 });
    expect(step(above('ink', { score: 1 }), 16, still).score).toBe(0);
  });

  it('연달아 10개를 받으면 방울 점수가 오른다', () => {
    expect(step(above('drop', { streak: 9 }), 16, still).score).toBe(2);
  });

  it('놓친 방울은 사라지고 연속 기록이 끊긴다', () => {
    const missed = step(above('drop', { streak: 3, items: [{ id: 1, kind: 'drop', r: 12, x: 12, y: FIELD.height + 11 }] }), 16, still);
    expect(missed).toMatchObject({ score: 0, streak: 0, items: [] });
  });

  it('화면 밖으로 나가지 않는다', () => {
    expect(step(newGame(), 16, { dir: 0, target: -100 }).x).toBe(PLAYER.width / 2);
    expect(step(newGame(), 16, { dir: 0, target: 999 }).x).toBe(FIELD.width - PLAYER.width / 2);
  });

  it('한 번에 50ms까지만 흐르고, 60초가 지나면 멈춘다', () => {
    expect(step(newGame(), 5_000, still).left).toBe(ROUND_MS - 50);
    const last = step({ ...newGame(), left: 10 }, 16, still);
    expect(last.left).toBe(0);
    expect(step(last, 16, still)).toBe(last);
  });

  it('때가 되면 화면 안에 새 방울이 위에서 나온다', () => {
    const [item] = step(newGame(), 16, still, () => 0.99).items;
    expect(item.kind).toBe('drop');
    expect(item.y).toBeLessThan(0);
    expect(item.x + item.r).toBeLessThanOrEqual(FIELD.width);
  });
});
