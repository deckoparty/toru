import { useCallback, useEffect, useRef, useState } from 'react';
import { FIELD, loadBest, newGame, PLAYER, saveBest, step, type Game, type ItemKind } from '../lib/breakGame';
import { deckoPortrait, PORTRAIT } from '../lib/deckoPortrait';
import { useStore } from '../store';
import { CupIcon } from './Icons';
import './CatalogPage.css';
import './BreakRoom.css';

type Phase = 'ready' | 'playing' | 'paused' | 'over';

const tones: Record<ItemKind, { fill: string; line: string }> = {
  drop: { fill: 'rgba(101, 185, 170, .35)', line: '#3f9f8f' },
  gold: { fill: 'rgba(232, 184, 62, .55)', line: '#b98612' },
  ink: { fill: '#453a52', line: '#8f7fb0' },
};

function draw(canvas: HTMLCanvasElement, game: Game, portrait: HTMLImageElement[]) {
  const context = canvas.getContext('2d');
  if (!context) return;
  const scale = canvas.width / FIELD.width;
  context.setTransform(scale, 0, 0, scale, 0, 0);
  context.clearRect(0, 0, FIELD.width, FIELD.height);
  for (const item of game.items) {
    const tone = tones[item.kind];
    context.beginPath();
    context.arc(item.x, item.y, item.r, 0, Math.PI * 2);
    context.fillStyle = tone.fill;
    context.strokeStyle = tone.line;
    context.lineWidth = 1.5;
    context.fill();
    context.stroke();
    if (item.kind === 'ink') { // 색만으로 가리지 않게 표시를 더한다
      const d = item.r * 0.35;
      context.beginPath();
      context.moveTo(item.x - d, item.y - d); context.lineTo(item.x + d, item.y + d);
      context.moveTo(item.x + d, item.y - d); context.lineTo(item.x - d, item.y + d);
      context.strokeStyle = '#e8e2f2';
      context.lineWidth = 2;
      context.stroke();
    }
  }
  const height = PLAYER.width * PORTRAIT.height / PORTRAIT.width;
  for (const layer of portrait) {
    if (layer.complete) context.drawImage(layer, game.x - PLAYER.width / 2, FIELD.height - height - 4, PLAYER.width, height);
  }
}

/** 쉬는시간: 일은 뒤에서 계속되고, 사용자를 찾는 창이 뜨거나 앱을 벗어나면 게임이 멈춘다. */
export function BreakRoom({ paused, unread, onClose }: { paused: boolean; unread: number; onClose: () => void }) {
  const persona = useStore(s => s.settings.persona);
  const working = useStore(s => s.running.length);
  const [phase, setPhase] = useState<Phase>('ready');
  const [hud, setHud] = useState({ score: 0, seconds: 60 });
  const [best, setBest] = useState(loadBest);
  const canvas = useRef<HTMLCanvasElement>(null);
  const game = useRef<Game>(newGame());
  const keys = useRef({ left: false, right: false });
  const target = useRef<number | null>(null);
  const portrait = useRef<HTMLImageElement[]>([]);

  const paint = useCallback(() => { if (canvas.current) draw(canvas.current, game.current, portrait.current); }, []);

  useEffect(() => {
    const element = canvas.current;
    if (element) {
      const ratio = window.devicePixelRatio || 1;
      element.width = FIELD.width * ratio * 1.5;
      element.height = FIELD.height * ratio * 1.5;
    }
    const { body, face } = deckoPortrait(persona);
    portrait.current = [body, face].map(src => {
      const image = new Image();
      image.onload = paint;
      image.src = src;
      return image;
    });
    paint();
  }, [persona, paint]);

  const pause = useCallback(() => {
    keys.current = { left: false, right: false };
    setPhase(current => current === 'playing' ? 'paused' : current);
  }, []);
  useEffect(() => { if (paused) pause(); }, [paused, pause]);
  useEffect(() => {
    const hidden = () => { if (document.hidden) pause(); };
    window.addEventListener('blur', pause);
    document.addEventListener('visibilitychange', hidden);
    return () => { window.removeEventListener('blur', pause); document.removeEventListener('visibilitychange', hidden); };
  }, [pause]);

  useEffect(() => {
    if (phase !== 'playing') return;
    let frame = 0;
    let last = performance.now();
    const tick = (now: number) => {
      const { left, right } = keys.current;
      game.current = step(game.current, now - last, { dir: left === right ? 0 : left ? -1 : 1, target: target.current });
      last = now;
      paint();
      const { score, left: rest } = game.current;
      const seconds = Math.ceil(rest / 1000);
      setHud(previous => previous.score === score && previous.seconds === seconds ? previous : { score, seconds });
      if (rest > 0) { frame = requestAnimationFrame(tick); return; }
      if (score > loadBest()) { saveBest(score); setBest(score); }
      setPhase('over');
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [phase, paint]);

  const play = () => {
    if (phase !== 'paused') {
      game.current = newGame();
      setHud({ score: 0, seconds: 60 });
    }
    target.current = null;
    setPhase('playing');
    canvas.current?.focus({ preventScroll: true });
  };

  const point = (clientX: number) => {
    const box = canvas.current?.getBoundingClientRect();
    if (box?.width) target.current = (clientX - box.left) / box.width * FIELD.width;
  };

  return <main className="catalog-page break-room" tabIndex={-1} aria-label="쉬는시간"
    onKeyDown={event => {
      if (event.nativeEvent.isComposing || event.defaultPrevented) return;
      if (event.key === 'Escape') { event.preventDefault(); if (phase === 'playing') pause(); else onClose(); return; }
      if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
      event.preventDefault();
      target.current = null;
      keys.current[event.key === 'ArrowLeft' ? 'left' : 'right'] = true;
    }}
    onKeyUp={event => {
      if (event.key === 'ArrowLeft') keys.current.left = false;
      if (event.key === 'ArrowRight') keys.current.right = false;
    }}>
    <header>
      <h1><CupIcon />쉬는시간</h1>
      <span className="catalog-count">최고 {best}점</span>
      <small role="status">{[working ? `방울 ${working}개가 일하는 중` : '', unread ? `새 알림 ${unread}개` : ''].filter(Boolean).join(' · ')}</small>
    </header>
    <div className="break-body">
      <div className="break-hud"><span><b>{hud.score}</b>점</span><span><b>{hud.seconds}</b>초</span>
        <button type="button" disabled={phase !== 'playing'} onClick={pause}>잠깐 멈춤</button></div>
      <div className="break-field">
        <canvas ref={canvas} tabIndex={0} aria-label="방울 받기 게임 판. 좌우 화살표나 마우스로 움직여요."
          onPointerMove={event => point(event.clientX)} onPointerDown={event => point(event.clientX)} />
        {phase !== 'playing' && <div className="break-cover">
          <b>{phase === 'ready' ? '방울 받기' : phase === 'paused' ? '잠깐 멈췄어요' : `${hud.score}점`}</b>
          <p>{phase === 'over' ? (hud.score > 0 && hud.score >= best ? '최고 기록이에요.' : '잘 쉬었나요?')
            : '60초 동안 방울을 받아요. 금방울은 5점, 먹물은 3점이 깎여요.'}</p>
          <button type="button" className="primary" onClick={play}>{phase === 'paused' ? '이어서 하기' : phase === 'over' ? '한 판 더' : '시작'}</button>
        </div>}
      </div>
    </div>
  </main>;
}
