/** 방울 목록과 대화 목록 사이 선에 쌓인 눈. 눈덩이를 굴려 눈사람을 만든다. */
export const BODY_MAX = 16;
export const HEAD_MAX = 11;
/** 이만큼 커져야 머리로 올릴 수 있다 */
export const HEAD_MIN = 8;
/** 손대지 않으면 녹기 시작하는 시간과 녹는 시간 */
export const MELT_AFTER_MS = 60_000;
export const MELT_MS = 4_000;
const START = 6;
// 굴린 1px 당 커지는 반지름. 머리는 짧게 굴려도 올릴 만큼 자란다.
const GROWTH = [0.02, 0.04];

export interface Ball { x: number; r: number; turn: number }
/** 첫 눈덩이가 몸통, 다 자란 뒤에 생기는 둘째가 머리다. man 은 눈사람이 선 자리 */
export interface Snow { balls: Ball[]; man: number | null }

export const freshSnow = (): Snow => ({ balls: [{ x: 48, r: START, turn: 0 }], man: null });
export const touched = (s: Snow) => s.man !== null || s.balls.length > 1 || s.balls[0].r !== START || s.balls[0].turn !== 0;

const clamp = (x: number, r: number, width: number) => Math.min(Math.max(x, r), Math.max(r, width - r));

/** index 눈덩이를 dx 만큼 굴린다. width 는 선의 길이 */
export function roll(snow: Snow, index: number, dx: number, width: number): Snow {
  const ball = snow.balls[index];
  if (snow.man !== null || !ball) return snow;
  const x = clamp(ball.x + dx, ball.r, width);
  const moved = Math.abs(x - ball.x);
  if (!moved) return snow;
  const r = Math.min(index === 0 ? BODY_MAX : HEAD_MAX, ball.r + moved * GROWTH[index]);
  const turn = ball.turn + (x - ball.x) / r * 180 / Math.PI;
  const balls = snow.balls.map((b, i) => i === index ? { x: clamp(x, r, width), r, turn } : b);

  if (balls.length === 1) {
    // 몸통이 다 자라면 반대편에 새 눈덩이가 생긴다.
    if (r >= BODY_MAX) balls.push({ x: balls[0].x < width / 2 ? width - 24 : 24, r: START, turn: 0 });
    return { balls, man: null };
  }
  const [body, head] = balls;
  if (head.r >= HEAD_MIN && Math.abs(body.x - head.x) <= (body.r + head.r) * 0.6) return { balls, man: body.x };
  return { balls, man: null };
}
