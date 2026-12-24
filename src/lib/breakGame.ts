/** 쉬는시간 미니게임: 60초 동안 떨어지는 방울을 받는다. 화면과 시간에 기대지 않는 규칙만 둔다. */
export const FIELD = { width: 360, height: 480 } as const;
export const PLAYER = { width: 76, height: 60 } as const;
export const ROUND_MS = 60_000;

export type ItemKind = 'drop' | 'gold' | 'ink';
export interface Item { id: number; kind: ItemKind; x: number; y: number; r: number }
export interface Game {
  x: number;
  items: Item[];
  score: number;
  /** 연달아 받은 방울 수. 10개마다 방울 점수가 1점씩 오른다 */
  streak: number;
  left: number;
  wait: number;
  seq: number;
}
/** dir 은 키보드, target 은 마우스·터치가 가리키는 가로 위치 */
export interface Input { dir: -1 | 0 | 1; target: number | null }

const KEY_SPEED = 0.34; // px/ms
const radius: Record<ItemKind, number> = { drop: 13, gold: 11, ink: 14 };
const catchY = FIELD.height - PLAYER.height;

export const newGame = (): Game => ({ x: FIELD.width / 2, items: [], score: 0, streak: 0, left: ROUND_MS, wait: 0, seq: 0 });

const clampX = (x: number) => Math.min(FIELD.width - PLAYER.width / 2, Math.max(PLAYER.width / 2, x));

export function step(game: Game, ms: number, input: Input, random: () => number = Math.random): Game {
  if (game.left <= 0) return game;
  const dt = Math.min(ms, 50, game.left); // 창이 느려져도 방울이 건너뛰지 않는다
  const x = clampX(input.target ?? game.x + input.dir * KEY_SPEED * dt);
  const pace = 1 - game.left / ROUND_MS; // 0 → 1 로 빨라진다
  const fall = (0.13 + 0.14 * pace) * dt;

  let { score, streak, seq } = game;
  let wait = game.wait - dt;
  const items: Item[] = [];
  for (const item of game.items) {
    const y = item.y + fall * (item.kind === 'gold' ? 1.35 : 1);
    const caught = y + item.r >= catchY && y - item.r <= FIELD.height - 14 && Math.abs(item.x - x) <= PLAYER.width / 2 + item.r * 0.5;
    if (caught) {
      if (item.kind === 'ink') { score = Math.max(0, score - 3); streak = 0; }
      else { streak += 1; score += (item.kind === 'gold' ? 5 : 1) + Math.floor(streak / 10); }
    } else if (y - item.r < FIELD.height) items.push({ ...item, y });
    else if (item.kind !== 'ink') streak = 0;
  }
  if (wait <= 0) {
    const roll = random();
    const kind: ItemKind = roll < 0.08 ? 'gold' : roll < 0.08 + 0.16 + 0.12 * pace ? 'ink' : 'drop';
    const r = radius[kind];
    seq += 1;
    items.push({ id: seq, kind, r, x: r + random() * (FIELD.width - r * 2), y: -r });
    wait = 620 - 270 * pace;
  }
  return { x, items, score, streak, seq, wait, left: game.left - dt };
}

const bestKey = 'toru-break-best';
export function loadBest(): number {
  try {
    const best = Number(localStorage.getItem(bestKey));
    return Number.isFinite(best) && best > 0 ? Math.floor(best) : 0;
  } catch { return 0; }
}
export function saveBest(score: number) {
  try { localStorage.setItem(bestKey, String(score)); } catch { /* 이 창에서만 유지된다 */ }
}
