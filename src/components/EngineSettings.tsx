import { useEffect, useId, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { inTauri } from '../lib/bridge';
import { allowsOffice, chosenEngine, connectionLabel, conversationEngine, ENGINES, providerName, type EngineId, type Provider } from '../lib/providers';
import { useStore } from '../store';
import type { Project } from '../types';
import { SettingTick } from './SettingControls';
import { ChevronIcon, CloseIcon, RefreshIcon } from './Icons';
import { EngineGlyph } from './EngineGlyph';
import { Popover } from './Popover';
import './EngineSettings.css';

export type Choice = { id: Provider | 'inherit'; label: string; hint: string; disabled?: boolean; graphic: ReactNode };

function EngineMark({ engine }: { engine: Choice['id'] }) {
  return <EngineGlyph engine={engine} />;
}

export function useChoices(target: Project | undefined, direct: boolean, every = false): Choice[] {
  const { agents, settings } = useStore();
  const supported = (id: EngineId) => allowsOffice(id) || (!!target && direct && id === 'gemini');
  // The input lists every CLI the app can work with, including the ones still being connected,
  // so the picker never reads as a single-provider choice. Settings lists the runnable ones only.
  const rows: Choice[] = ENGINES.filter(e => every || supported(e.id)).map(e => {
    const seen = direct ? agents[e.id]?.installed : agents[e.id]?.office_installed;
    const blocked = !supported(e.id) || (inTauri && seen !== true);
    return { id: e.id as Provider, label: e.name, disabled: blocked, graphic: <EngineMark engine={e.id as Provider} />,
      hint: !supported(e.id) && e.id === 'gemini' ? '개별 방울에서 연결'
        : inTauri && supported(e.id) && !direct && e.id === 'codex' && agents.codex?.installed && seen === false
        ? '네이티브 버전 필요' : connectionLabel(e, seen === undefined ? undefined : { installed: seen }, inTauri) };
  });
  if (target) rows.unshift({ id: 'inherit', label: '기본 모델 사용', graphic: <EngineMark engine="inherit" />,
    hint: settings.engine ? providerName(settings.engine) : '기본 모델 미선택' });
  return rows;
}

export function ChoiceText({ choice, checked }: { choice: Choice; checked: boolean }) {
  return <>
    <span className="engine-card-mark">{choice.graphic}</span>
    <span className="engine-card-label"><b>{choice.label}</b><small>{choice.hint}</small></span>
    {checked && <span className="engine-card-tick"><SettingTick /></span>}
  </>;
}

export function EngineSettings() {
  const { agents, settings, setSettings, refreshAgents } = useStore();
  const choices = useChoices(undefined, false);
  const radioName = useId();
  const [scanning, setScanning] = useState(false);
  const [notice, setNotice] = useState('');
  const scan = async () => {
    setScanning(true);
    try { await refreshAgents(); setNotice('설치 상태를 다시 확인했어요.'); }
    catch { setNotice('설치 상태를 확인하지 못했어요.'); }
    finally { setScanning(false); }
  };
  return <section className="engine-settings">
    <header className="engine-settings-head">
      <h4>기본 모델</h4>
      {inTauri && <button type="button" className="engine-rescan" disabled={scanning} onClick={() => void scan()}><RefreshIcon />다시 확인</button>}
    </header>
    <p className="engine-help">메인 대화와 새 방울이 함께 사용해요. 이어가는 대화는 원래 모델을 유지해요.</p>
    <fieldset className="engine-cards" aria-label="기본 모델">
      {choices.map(choice => {
        const checked = settings.engine === choice.id;
        return <label className="engine-card" key={choice.id} data-picked={checked || undefined} data-unavailable={choice.disabled || undefined}>
          <input className="setting-native-input" type="radio" name={radioName} aria-label={choice.label} checked={checked}
            disabled={choice.disabled} onChange={() => {
              if (!allowsOffice(choice.id)) return;
              try { setSettings({ engine: choice.id }); setNotice('기본 모델: ' + choice.label); }
              catch { setNotice('모델 설정을 저장하지 못했어요.'); }
            }} />
          <ChoiceText choice={choice} checked={checked} />
        </label>;
      })}
    </fieldset>
    <p className="engine-inherit-note">방울 하나만 다르게 쓰려면 사이드바의 방울 설정이나 대화 입력창에서 모델을 바꾸세요.</p>
    <div className="engine-upcoming" aria-label="추가 모델">
      <div><span>Gemini</span><small>개별 방울에서 연결</small></div>
      {ENGINES.filter(engine => engine.scope === 'discovery').map(engine => (
        <div key={engine.id}><span>{engine.name}</span><small>{connectionLabel(engine, agents[engine.id], inTauri)}</small></div>
      ))}
    </div>
    <p className="engine-note" role="status">{notice || (inTauri ? '여기서는 설치 여부만 확인해요.' : '브라우저 미리보기에서는 실제 모델에 연결하지 않아요.')}</p>
  </section>;
}

export function moveFocus(e: KeyboardEvent<HTMLDivElement>) {
  if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(e.key) || e.nativeEvent.isComposing) return;
  const items = [...e.currentTarget.querySelectorAll<HTMLButtonElement>('button[role=menuitemradio]:not(:disabled)')];
  if (!items.length) return;
  e.preventDefault();
  const i = items.indexOf(document.activeElement as HTMLButtonElement);
  const next = e.key === 'Home' ? 0 : e.key === 'End' ? items.length - 1
    : i < 0 ? 0 : (i + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length;
  items[next].focus();
}

export function EnginePicker({ project, direct = false, onOpen, onSettings }: {
  project?: Project; direct?: boolean; onOpen?: (value: boolean) => void; onSettings?: () => void;
}) {
  const { settings, agents, setSettings, setDropEngine } = useStore();
  const choices = useChoices(project, direct, true);
  const [anchor, setAnchor] = useState<HTMLButtonElement | null>(null);
  const [visible, show] = useState(false);
  const exit = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const [notice, setNotice] = useState('');
  const [saving, setSaving] = useState(false);
  const id = useId();
  const chosen = chosenEngine(settings.engine, project);
  const current = direct && project ? conversationEngine(settings.engine, project) : chosen;
  const selected = project ? project.engine ?? 'inherit' : settings.engine;
  const label = current ? providerName(current) : '모델 선택';
  const pendingCaption = current && current !== chosen;
  const unsupported = !direct && current === 'gemini';
  const unavailable = current && inTauri && !(direct ? agents[current]?.installed : agents[current]?.office_installed);
  useEffect(() => () => { clearTimeout(exit.current); onOpen?.(false); }, [onOpen]);
  const close = (restore = false) => {
    if (!visible) return;
    if (restore) anchor?.focus();
    show(false);
    const detach = () => { setAnchor(null); onOpen?.(false); };
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) detach();
    else exit.current = setTimeout(detach, 170);
  };
  const choose = async (choice: Choice) => {
    if (choice.disabled || saving) return;
    setSaving(true);
    try {
      if (project) await setDropEngine(project.id, choice.id === 'inherit' ? undefined : choice.id);
      else if (allowsOffice(choice.id)) setSettings({ engine: choice.id });
      close(true);
    } catch { setNotice('모델 설정을 저장하지 못했어요. 다시 선택해 주세요.'); }
    finally { setSaving(false); }
  };
  return <>
    <button className="office-engine-control" type="button" aria-label={current ? '모델 선택: ' + label + (unavailable && !unsupported ? ' · 설치 확인' : '') : label}
      aria-haspopup="dialog" aria-expanded={visible} aria-controls={visible ? id : undefined} title={pendingCaption ? '이 대화는 기존 모델로 이어가요.' : undefined}
      onClick={e => {
        if (visible) { close(); return; }
        clearTimeout(exit.current); setNotice(''); setAnchor(e.currentTarget); show(true); onOpen?.(true);
      }}>
      {current && <span className="engine-glyph"><EngineGlyph engine={current} /></span>}{label}{unavailable && !unsupported && <span className="office-engine-missing">설치 확인</span>}<ChevronIcon />
    </button>
    {anchor?.isConnected && <Popover anchor={anchor} onClose={() => close()} align="right" minWidth={248} focusWithin adaptive floating visible={visible}>
      <section className="engine-picker" id={id} role="dialog" aria-labelledby={id + '-heading'}>
        <header>
          <h2 id={id + '-heading'}>{project ? project.name + '의 모델' : '기본 모델'}</h2>
          <button type="button" className="iconbtn" aria-label="모델 선택 닫기" onClick={() => close(true)}><CloseIcon /></button>
        </header>
        {!!pendingCaption && <p>현재 대화는 {label}로 이어가고, 바꾼 모델은 새 대화부터 적용돼요.</p>}
        {unsupported && <p>Gemini는 이 방울을 직접 열어 사용할 수 있어요.</p>}
        <div className="engine-picker-options" role="menu" aria-label="모델 선택" onKeyDown={moveFocus}>
          {choices.map(choice => {
            const checked = selected === choice.id;
            return <button key={choice.id} type="button" className="engine-card" role="menuitemradio" aria-checked={checked}
              aria-current={checked || undefined} data-popover-focus={choices.find(c => !c.disabled)?.id === choice.id || undefined}
              data-picked={checked || undefined} disabled={choice.disabled || saving}
              onClick={() => void choose(choice)}><ChoiceText choice={choice} checked={checked} /></button>;
          })}
        </div>
        {notice && <p role="alert">{notice}</p>}
        {onSettings && <button type="button" className="engine-picker-more" onClick={() => { close(true); onSettings(); }}>모델 설정 열기</button>}
      </section>
    </Popover>}
  </>;
}
