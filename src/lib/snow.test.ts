import { describe, expect, it } from 'vitest';
import { BODY_MAX, drop, freshSnow, HEAD_MAX, HEAD_MIN, roll, snowSeason, touched, type Snow } from './snow';

const width = 260;
const rollBy = (snow: Snow, index: number, dx: number, times: number) => {
  for (let i = 0; i < times; i++) snow = roll(snow, index, i % 2 ? -dx : dx, width);
  return snow;
};
// 48 → 148 → 48 … 다섯 번째에 다 자라 148에 서고, 둘째는 왼쪽 끝(24)에 생긴다. 한 번 더 굴려 몸통을 48로 보낸 뒤 다시 148로 둔다.
const grown = () => rollBy(freshSnow(), 0, 100, 7);

describe('눈사람', () => {
  it('12월에만 있다', () => {
    expect(snowSeason(new Date(2026, 11, 1, 0, 0))).toBe(true);
    expect(snowSeason(new Date(2026, 11, 31, 23, 59))).toBe(true);
    expect(snowSeason(new Date(2027, 0, 1, 0, 0))).toBe(false);
    expect(snowSeason(new Date(2026, 10, 30, 23, 59))).toBe(false);
  });

  it('처음에는 손대지 않은 눈덩이 하나다', () => {
    expect(freshSnow().balls).toHaveLength(1);
    expect(touched(freshSnow())).toBe(false);
  });

  it('굴리면 커지고, 선 밖으로는 나가지 않는다', () => {
    const once = roll(freshSnow(), 0, 50, width);
    expect(once.balls[0].r).toBeGreaterThan(freshSnow().balls[0].r);
    expect(touched(once)).toBe(true);
    const far = roll(freshSnow(), 0, 9_999, width).balls[0];
    expect(far.x + far.r).toBeLessThanOrEqual(width);
  });

  it('일정 크기에서 멈추고 둘째 눈덩이가 생긴다', () => {
    const snow = grown();
    expect(snow.balls).toHaveLength(2);
    expect(snow.balls[0].r).toBe(BODY_MAX);
    expect(rollBy(snow, 0, 20, 4).balls[0].r).toBe(BODY_MAX);
  });

  it('굴려서 닿는 것만으로는 합쳐지지 않는다', () => {
    const snow = grown();
    const [body, head] = snow.balls;
    const near = roll(snow, 1, body.x - head.x, width);
    expect(near.balls[1].x).toBe(body.x);
    expect(near.man).toBeNull();
    expect(rollBy(snow, 1, 40, 20).balls[1].r).toBe(HEAD_MAX);
  });

  it('키운 눈덩이를 들어 몸통 위에 놓아야 눈사람이 된다', () => {
    const snow = rollBy(grown(), 1, 40, 4);
    const [body, head] = snow.balls;
    expect(head.r).toBeGreaterThanOrEqual(HEAD_MIN);
    expect(drop(snow, body.x + 4, BODY_MAX * 2, width).man).toBe(body.x);
    expect(drop(snow, body.x, 2, width).man).toBeNull(); // 낮게 놓으면 선에 남는다
    const aside = drop(snow, body.x + 80, 60, width);
    expect(aside.man).toBeNull();
    expect(aside.balls[1].x).toBe(body.x + 80);
  });

  it('덜 자란 눈덩이는 올려도 떨어진다', () => {
    const snow = grown();
    expect(drop(snow, snow.balls[0].x, BODY_MAX * 2, width).man).toBeNull();
  });

  it('눈사람은 더 굴러가지 않는다', () => {
    const snow = rollBy(grown(), 1, 40, 4);
    const man = drop(snow, snow.balls[0].x, BODY_MAX * 2, width);
    expect(roll(man, 0, 30, width)).toBe(man);
  });
});
