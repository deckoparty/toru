import { useEffect, useMemo, useState } from 'react';
import type { Automation } from '../types';
import { inTauri } from '../lib/bridge';
import { lastRunLabel, nextRun, scheduleLabel, WEEKDAY_NAMES, weekdayIndex } from '../lib/schedule';
import { upcomingWhen } from '../lib/when';
import { useStore } from '../store';
import { PlusIcon, TrashIcon, ZapIcon } from './Icons';
import { ProjectMark } from './ProjectMark';
import { Select } from './Select';
import { ToolbarIcon } from './ToolbarIcon';
import './CatalogPage.css';

/**
 * 자동화 목록. 각 행은 세 열로 맞춘다: 일과 대상(어디서 맡기는지), 일정(주기·다음 실행·마지막 결과), 사용(켜기·지우기).
 * 달력·시계는 ‘일정’으로 읽혀 자동화에는 번개 표식을 쓴다.
 */
export function Automations({ onClose, onNew, onDelete }: { onClose: () => void; onNew: () => void; onDelete: (a: Automation) => void }) {
  const data = useStore(s => s.data);
  const setAutomationEnabled = useStore(s => s.setAutomationEnabled);
  const [clock, setClock] = useState(() => new Date());
  const automations = data.automations ?? [];
  const byId = useMemo(() => new Map(data.projects.map(p => [p.id, p])), [data.projects]);
  const off = automations.filter(a => !a.enabled).length;
  useEffect(() => {
    const timer = setInterval(() => setClock(new Date()), 60_000);
    return () => clearInterval(timer);
  }, []);
  return <main className="catalog-page" tabIndex={-1} aria-label="자동화"
    onKeyDown={event => { if (event.key !== 'Escape' || event.nativeEvent.isComposing || event.defaultPrevented) return; event.preventDefault(); onClose(); }}>
    <header>
      <h1><ZapIcon />자동화</h1>
      {!!automations.length && <span className="catalog-count">{off ? `${automations.length}개 · ${off}개 꺼짐` : `${automations.length}개`}</span>}
      <small>{inTauri ? 'Toru가 켜져 있을 때 실행돼요.' : '예시 자동화 · 저장만 되고 실행은 연결되어 있지 않아요.'}</small>
      <button type="button" className="primary catalog-new" onClick={onNew}><PlusIcon />새 자동화</button>
    </header>
    {!!automations.length && <div className="catalog-columns has-side" aria-hidden="true">
      <span>일과 대상</span><span>일정</span><span>사용</span>
    </div>}
    {automations.length > 0 && <ul className="catalog-list">
      {automations.map(a => {
        // 대상 방울의 표식을 앞에 세운다. 일반 대화는 또르 방울, 지워진 방울은 번개.
        const target = a.project ? byId.get(a.project) : undefined;
        return <li key={a.id} className="catalog-row has-side" data-off={!a.enabled || undefined}>
          <div className="catalog-main">
            <span className="catalog-mark">
              {a.project === null ? <ToolbarIcon name="drop" /> : target ? <ProjectMark space={target} size={24} /> : <ZapIcon />}
            </span>
            <div className="catalog-body">
              <b>{a.name}</b>
              <span className="catalog-meta">{a.project === null ? '일반 대화' : target ? target.name : '지워진 방울'}</span>
              <span className="catalog-detail">{a.prompt}</span>
            </div>
          </div>
          <div className="catalog-side">
            <span className="catalog-cadence">{scheduleLabel(a.schedule)}</span>
            <span className="catalog-when">{a.enabled ? <>다음 실행 {upcomingWhen(nextRun(a.schedule, clock), clock)}</> : '꺼짐'}</span>
            <small title={a.lastRun?.note}>{a.lastRun ? `마지막 실행 ${lastRunLabel(a.lastRun, clock)}` : '아직 실행되지 않았어요'}</small>
          </div>
          <div className="catalog-manage">
            <label className="catalog-switch">
              <input type="checkbox" role="switch" aria-label={`${a.name} 사용`} checked={a.enabled} onChange={e => setAutomationEnabled(a.id, e.target.checked)} />
              <span className="catalog-track" aria-hidden="true"><i /></span>
            </label>
            <button type="button" className="iconbtn catalog-delete" aria-label={`${a.name} 삭제`} title="삭제" onClick={() => onDelete(a)}><TrashIcon /></button>
          </div>
        </li>;
      })}
    </ul>}
    {!automations.length && <div className="catalog-empty">
      <span className="catalog-empty-mark" aria-hidden="true"><ZapIcon /></span>
      <b>아직 자동화가 없어요</b>
      <small>정해진 시각에 에이전트에게 반복해서 맡길 일을 만들어 두세요.</small>
      <button type="button" className="primary" onClick={onNew}><PlusIcon />자동화 만들기</button>
    </div>}
  </main>;
}

export function AutomationDialog({ close, onCreate }: { close: () => void; onCreate: (input: Omit<Automation, 'id' | 'createdAt'>) => void }) {
  const projects = useStore(s => s.data.projects);
  const [name, setName] = useState('');
  const [prompt, setPrompt] = useState('');
  const [target, setTarget] = useState('');
  const [cadence, setCadence] = useState('daily');
  const [weekday, setWeekday] = useState('월');
  const [time, setTime] = useState('09:00');
  const valid = !!name.trim() && !!prompt.trim() && /^\d{2}:\d{2}$/.test(time);
  return <div className="overlay" onMouseDown={e => e.target === e.currentTarget && close()}>
    <form className="modal automation-form" role="dialog" aria-modal="true" aria-labelledby="automation-heading" onSubmit={e => {
    e.preventDefault();
    if (!valid) return;
    onCreate({
      name: name.trim(), prompt: prompt.trim(), project: target || null, enabled: true,
      schedule: cadence === 'weekly' ? { kind: 'weekly', weekday: weekdayIndex(weekday), time } : { kind: cadence as 'daily' | 'weekdays', time },
    });
  }}>
    <h3 id="automation-heading">새 자동화</h3>
    <label className="field"><span className="fieldlabel">이름</span>
      <input data-modal-focus autoFocus value={name} onChange={e => setName(e.target.value)} placeholder="아침 브리핑" /></label>
    <label className="field"><span className="fieldlabel">맡길 일</span>
      <textarea value={prompt} onChange={e => setPrompt(e.target.value)} placeholder="정해진 시각마다 에이전트에게 맡길 일을 적어 주세요" /></label>
    <div className="field"><span className="fieldlabel">대상</span>
      <Select value={target} onChange={setTarget} label="대상 방울" options={[{ value: '', label: '일반 대화' }, ...projects.map(p => ({ value: p.id, label: p.name }))]} /></div>
    <fieldset className="field automation-schedule">
      <legend className="fieldlabel">실행 일정</legend>
      <div className="automation-fields">
        <Select value={cadence} onChange={setCadence} label="주기" options={[{ value: 'daily', label: '매일' }, { value: 'weekdays', label: '주중' }, { value: 'weekly', label: '매주' }]} />
        {cadence === 'weekly' && <Select value={weekday} onChange={setWeekday} label="요일" options={WEEKDAY_NAMES.map(d => ({ value: d, label: `${d}요일` }))} />}
        <input type="time" aria-label="시각" value={time} onChange={e => setTime(e.target.value)} />
      </div>
    </fieldset>
    <div className="actions"><button type="button" onClick={close}>취소</button><button className="primary" disabled={!valid}>만들기</button></div>
  </form>
  </div>;
}
