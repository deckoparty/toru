import { useMemo } from 'react';
import { inTauri } from '../lib/bridge';
import { shortWhen } from '../lib/when';
import { useStore } from '../store';
import { BookOpenIcon } from './Icons';
import { ProjectMark } from './ProjectMark';
import './CatalogPage.css';

export function Skills({ onClose }: { onClose: () => void }) {
  const data = useStore(s => s.data);
  const setSkillEnabled = useStore(s => s.setSkillEnabled);
  const skills = data.skills ?? [];
  const byId = useMemo(() => new Map(data.projects.map(p => [p.id, p])), [data.projects]);
  const off = skills.filter(s => !s.enabled).length;
  return <main className="catalog-page" tabIndex={-1} aria-label="스킬"
    onKeyDown={event => { if (event.key !== 'Escape' || event.nativeEvent.isComposing || event.defaultPrevented) return; event.preventDefault(); onClose(); }}>
    <header>
      <h1><BookOpenIcon />스킬</h1>
      {!!skills.length && <span className="catalog-count">{off ? `${skills.length}개 · ${off}개 꺼짐` : `${skills.length}개`}</span>}
      {!inTauri && <small>예시 스킬 · 실행기의 스킬 목록은 아직 연결되어 있지 않아요.</small>}
    </header>
    {!!skills.length && <div className="catalog-columns" aria-hidden="true"><span>스킬과 범위</span><span>사용</span></div>}
    {skills.length > 0 && <ul className="catalog-list">
      {skills.map(s => {
        const owner = s.project ? byId.get(s.project) : undefined;
        return <li key={s.id} className="catalog-row" data-off={!s.enabled || undefined}>
          <div className="catalog-main">
            <span className="catalog-mark"><BookOpenIcon /></span>
            <div className="catalog-body">
              <b>{s.name}</b>
              <span className="catalog-detail">{s.description}</span>
              <span className="catalog-meta">{s.project === undefined ? '앱 전체' : owner ? <><ProjectMark space={owner} size={15} />{owner.name}</> : '지워진 방울'} · 갱신 {shortWhen(s.updatedAt)}</span>
            </div>
          </div>
          <div className="catalog-manage">
            <label className="catalog-switch">
              <input type="checkbox" role="switch" aria-label={`${s.name} 사용`} checked={s.enabled} onChange={e => setSkillEnabled(s.id, e.target.checked)} />
              <span className="catalog-track" aria-hidden="true"><i /></span>
            </label>
          </div>
        </li>;
      })}
    </ul>}
    {!skills.length && <div className="catalog-empty">
      <span className="catalog-empty-mark" aria-hidden="true"><BookOpenIcon /></span>
      <b>아직 스킬이 없어요</b>
      <small>에이전트가 쓸 수 있는 스킬은 실행기의 스킬 목록에서 불러와요.</small>
    </div>}
  </main>;
}
