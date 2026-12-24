import { describe, expect, it } from 'vitest';
import { BODY_MAX, freshSnow, HEAD_MAX, HEAD_MIN, roll, touched, type Snow } from './snow';

const width = 260;
const rollBy = (snow: Snow, index: number, dx: number, times: number) => {
  for (let i = 0; i < times; i++) snow = roll(snow, index, i % 2 ? -dx : dx, width);
  return snow;
};
// 48 → 148 → 48 … 다섯 번째에 다 자라 148에 서고, 둘째는 왼쪽 끝(24)에 생긴다. 한 번 더 굴려 몸통을 48로 보낸 뒤 다시 148로 둔다.
const grown = () => rollBy(freshSnow(), 0, 100, 7);

describe('눈사람', () => {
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

  it('작은 눈덩이는 겹쳐도 합쳐지지 않고, 키워서 겹치면 눈사람이 된다', () => {
    const snow = grown();
    const [body, head] = snow.balls;
    const early = roll(snow, 1, body.x - head.x, width);
    expect(early.balls[1].r).toBeGreaterThanOrEqual(HEAD_MIN); // 반대편에서 굴려 오면 충분히 자란다
    expect(early.man).toBe(body.x);
    const near = { ...snow, balls: [body, { ...head, x: body.x + 1 }] };
    expect(roll(near, 1, -1, width).man).toBeNull();
    const big = rollBy(snow, 1, body.x < width / 2 ? -20 : 20, 20);
    expect(big.balls[1].r).toBeLessThanOrEqual(HEAD_MAX);
  });

  it('눈사람은 더 굴러가지 않는다', () => {
    const snow = grown();
    const man = roll(snow, 1, snow.balls[0].x - snow.balls[1].x, width);
    expect(roll(man, 0, 30, width)).toBe(man);
  });
});
