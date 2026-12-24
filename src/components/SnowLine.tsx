import { useEffect, useRef, useState } from 'react';
import { BODY_MAX, freshSnow, HEAD_MAX, MELT_AFTER_MS, MELT_MS, roll, touched, type Ball } from '../lib/snow';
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

/** 선 위에 쌓인 눈. 눈덩이를 끌거나 좌우 화살표로 굴린다. 1분 동안 그대로 두면 녹고 처음으로 돌아간다. */
export function SnowLine() {
  const [snow, setSnow] = useState(freshSnow);
  const [melting, setMelting] = useState(false);
  const [holding, setHolding] = useState(false);
  const line = useRef<HTMLDivElement>(null);
  const drag = useRef<{ index: number; x: number } | null>(null);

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
    const release = () => { drag.current = null; setHolding(false); };
    window.addEventListener('pointerup', release);
    window.addEventListener('pointercancel', release);
    return () => { window.removeEventListener('pointerup', release); window.removeEventListener('pointercancel', release); };
  }, [holding]);

  const push = (index: number, dx: number) => {
    const width = line.current?.clientWidth ?? 0;
    if (width && !melting) setSnow(current => roll(current, index, dx, width));
  };

  const ball = ({ x, r, turn }: Ball, index: number) => <button key={index} type="button" className="snowball"
    aria-label={index ? '둘째 눈덩이 굴리기' : '눈덩이 굴리기'}
    style={{ left: x - r, width: r * 2, height: r * 2 }}
    onPointerDown={event => {
      event.currentTarget.setPointerCapture(event.pointerId);
      drag.current = { index, x: event.clientX };
      setHolding(true);
    }}
    onPointerMove={event => {
      const held = drag.current;
      if (!held || held.index !== index) return;
      const dx = event.clientX - held.x;
      held.x = event.clientX;
      push(index, dx);
    }}
    onKeyDown={event => {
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
