import { useEffect, useRef, useState } from 'react';
import { BODY_MAX, drop, freshSnow, HEAD_MAX, MELT_AFTER_MS, MELT_MS, roll, snowSeason, touched, type Ball } from '../lib/snow';
import './SnowLine.css';

function Snowman({ x }: { x: number }) {
  return <svg className="snowman" style={{ left: x - 26 }} width="52" height="56" viewBox="0 0 52 56" aria-hidden="true">
    <path className="snow-twig" d="M13 35 2 27m4 3-4 2m37 3 11-8m-4 3 4 2" />
    <circle className="snow-fill" cx="26" cy="39" r={BODY_MAX} />
    <circle className="snow-fill" cx="26" cy="15" r={HEAD_MAX} />
    <circle className="snow-coal" cx="22" cy="13" r="1.7" /><circle className="snow-coal" cx="30" cy="13" r="1.7" />
    <path className="snow-nose" d="m26 16 9 2.5-9 1.5z" />
    <circle className="snow-coal" cx="26" cy="35" r="1.5" /><circle className="snow-coal" cx="26" cy="43" r="1.5" />
  </svg>;
}

/** 이만큼 위로 끌면 굴리던 머리 눈덩이가 손에 들린다 */
const LIFT_AT = 12;

/** 선 위에 쌓인 눈. 눈덩이를 좌우로 끌어 굴리고, 작은 눈덩이는 위로 끌어 들어 올린다(화살표 키도 같다). 1분 동안 그대로 두면 녹고 처음으로 돌아간다. */
function Snowfield() {
  const [snow, setSnow] = useState(freshSnow);
  const [melting, setMelting] = useState(false);
  const [holding, setHolding] = useState(false);
  const line = useRef<HTMLDivElement>(null);
  const drag = useRef<{ index: number; x: number; y: number; lifted: boolean } | null>(null);
  const [lift, setLift] = useState<{ x: number; up: number } | null>(null);

  /** 화면 좌표를 선 기준 가로 위치와 높이로 바꾼다 */
  const onLine = (event: { clientX: number; clientY: number }) => {
    const box = line.current!.getBoundingClientRect();
    return { x: event.clientX - box.left, up: box.top - event.clientY, width: box.width };
  };

  useEffect(() => {
    if (holding || !touched(snow)) return;
    const melt = setTimeout(() => setMelting(true), MELT_AFTER_MS);
    return () => clearTimeout(melt);
  }, [snow, holding]);
  useEffect(() => {
    if (!melting) return;
    const reset = setTimeout(() => { setSnow(freshSnow()); setMelting(false); }, MELT_MS);
    return () => clearTimeout(reset);
  }, [melting]);

  // 끌던 눈덩이는 눈사람이 되면서 사라질 수 있어, 손을 뗀 것은 창에서 듣는다.
  useEffect(() => {
    if (!holding) return;
    const release = (event: PointerEvent) => {
      if (drag.current?.lifted && line.current) {
        const { x, up, width } = onLine(event);
        setSnow(current => drop(current, x, event.type === 'pointerup' ? up : 0, width));
      }
      drag.current = null; setHolding(false); setLift(null);
    };
    window.addEventListener('pointerup', release);
    window.addEventListener('pointercancel', release);
    return () => { window.removeEventListener('pointerup', release); window.removeEventListener('pointercancel', release); };
  }, [holding]);

  const push = (index: number, dx: number) => {
    const width = line.current?.clientWidth ?? 0;
    if (width && !melting) setSnow(current => roll(current, index, dx, width));
  };

  const ball = ({ x, r, turn }: Ball, index: number) => <button key={index} type="button" className="snowball"
    aria-label={index ? '둘째 눈덩이 굴리기, 위 화살표로 올리기' : '눈덩이 굴리기'}
    data-lifted={(index === 1 && !!lift) || undefined}
    style={index === 1 && lift ? { left: lift.x - r, bottom: lift.up - r - 3, width: r * 2, height: r * 2 } : { left: x - r, width: r * 2, height: r * 2 }}
    onPointerDown={event => {
      event.currentTarget.setPointerCapture(event.pointerId);
      drag.current = { index, x: event.clientX, y: event.clientY, lifted: false };
      setHolding(true);
    }}
    onPointerMove={event => {
      const held = drag.current;
      if (!held || held.index !== index) return;
      if (index === 1 && !melting && held.y - event.clientY > LIFT_AT) held.lifted = true;
      if (held.lifted) { const { x, up } = onLine(event); setLift({ x, up }); return; }
      const dx = event.clientX - held.x;
      held.x = event.clientX;
      push(index, dx);
    }}
    onKeyDown={event => {
      if (index === 1 && event.key === 'ArrowUp' && !melting) {
        event.preventDefault();
        const width = line.current?.clientWidth ?? 0;
        setSnow(current => drop(current, current.balls[1]?.x ?? 0, BODY_MAX, width));
        return;
      }
      if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
      event.preventDefault();
      push(index, event.key === 'ArrowLeft' ? -12 : 12);
    }}>
    <span style={{ transform: `rotate(${turn}deg)` }} />
  </button>;

  return <div className="snow-line" ref={line} data-melting={melting || undefined}>
    <svg className="snow-pile" viewBox="0 0 260 10" preserveAspectRatio="none" aria-hidden="true">
      <path d="M0 10V7c10-4 22-4 32-1 10-5 27-5 36-1 12-3 24-3 34 0 9-5 25-5 35-1 13-3 27-3 37 1 12-5 28-4 37-1 11-4 28-4 39 0 4-1 7 0 10 1v5z" />
    </svg>
    <div className="snow-things">
      {snow.man !== null ? <Snowman x={snow.man} /> : snow.balls.map(ball)}
    </div>
  </div>;
}

/** 12월에만 눈이 온다. 앱을 켜 둔 채 해가 바뀌어도 1분 안에 사라진다. */
export function SnowLine() {
  const [season, setSeason] = useState(() => snowSeason(new Date()));
  useEffect(() => {
    const check = setInterval(() => setSeason(snowSeason(new Date())), 60_000);
    return () => clearInterval(check);
  }, []);
  return season ? <Snowfield /> : null;
}
