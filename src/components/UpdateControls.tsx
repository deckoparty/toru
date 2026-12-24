import { useEffect, useState } from 'react';
import { inTauri } from '../lib/bridge';
import { currentHold, useUpdate } from '../lib/updater';
import { SettingSwitch } from './SettingControls';

/** 제목 줄 칩: 새 버전을 내려받아 두면 나타나고, 누르면 지금 설치하고 다시 켠다. */
export function UpdateChip() {
  const { phase, version, install } = useUpdate();
  const [notice, setNotice] = useState('');
  useEffect(() => {
    if (!notice) return;
    const hide = setTimeout(() => setNotice(''), 4_000);
    return () => clearTimeout(hide);
  }, [notice]);
  if (phase !== 'ready' && phase !== 'installing') return null;
  return <button type="button" className="tb-nav" disabled={phase === 'installing'} title={`${version} 설치하고 다시 켜기`}
    onClick={() => {
      const hold = currentHold();
      if (hold) setNotice(hold === 'work' ? '작업이 끝난 뒤 눌러 주세요' : '쓰던 글을 보낸 뒤 눌러 주세요');
      else void install();
    }}><span role="status">{phase === 'installing' ? '설치 중…' : notice || `업데이트 ${version}`}</span></button>;
}

const messages = {
  idle: '', checking: '확인하는 중이에요.', latest: '최신 버전이에요.', downloading: '새 버전을 내려받는 중이에요.',
  ready: '내려받았어요. 제목 줄의 업데이트를 누르면 바로 설치해요.', installing: '설치하는 중이에요.', error: '업데이트를 확인하거나 설치하지 못했어요.',
} as const;

export function UpdateSettings() {
  const { phase, auto, setAuto, check } = useUpdate();
  const [current, setCurrent] = useState('');
  useEffect(() => {
    if (inTauri) void import('@tauri-apps/api/app').then(app => app.getVersion()).then(setCurrent).catch(() => {});
  }, []);
  return <>
    <h5>업데이트</h5>
    <SettingSwitch title="자동 업데이트" detail="새 버전을 받아 두고, 작업이 없고 잠시 쉴 때 설치해 다시 켜요." checked={auto} onChange={setAuto} />
    <p className="engine-note" role="status">{current && `현재 ${current}. `}{messages[phase]}</p>
    <button type="button" disabled={!inTauri || phase === 'checking' || phase === 'downloading' || phase === 'installing'}
      onClick={() => void check()}>업데이트 확인</button>
  </>;
}
