import { useEffect, useLayoutEffect, useRef, useState, type FormEvent } from 'react';
import { inTauri, openPath } from '../lib/bridge';
import { chosenEngine, conversationEngine, providerName, type Provider } from '../lib/providers';
import { useStore } from '../store';
import type { Project, Section } from '../types';
import type { Ask } from './Confirm';
import { ChoiceText, moveFocus, useChoices, type Choice } from './EngineSettings';
import { BackIcon, ChevronIcon, CloseIcon, FolderIcon, MoreIcon, PlusIcon, TrashIcon } from './Icons';
import { Popover } from './Popover';
import { ProjectMark } from './ProjectMark';
import { SettingTick } from './SettingControls';
import './EngineSettings.css';
import './DropSettings.css';

type SettingsPage = 'main' | 'name' | 'section' | 'model';

/** 사이드바 방울 행 옆의 설정 버튼. 목록 전체 보기 화면 없이 각 방울에서 바로 고친다. */
export function DropSettings({ project, active, onAsk }: { project: Project; active: boolean; onAsk: (ask: Ask) => void }) {
  const { data, settings, running, renameSession, addSection, moveSession, deleteSession, setDropEngine } = useStore();
  const choices = useChoices(project, true);
  const [anchor, setAnchor] = useState<HTMLButtonElement | null>(null);
  const [width, setWidth] = useState(236);
  const [page, setPage] = useState<SettingsPage>('main');
  const close = (restore = false) => {
    if (restore) anchor?.focus({ preventScroll: true });
    setAnchor(null); setPage('main');
  };
  useEffect(() => { if (!active) { setAnchor(null); setPage('main'); } }, [active]);
  const chooseModel = async (choice: Choice) => {
    const next = choice.id === 'inherit' ? undefined : choice.id;
    if (next !== project.engine) await setDropEngine(project.id, next);
    close(true);
  };
  return <>
    <button type="button" className="drop-nav-more" aria-label={`${project.name} 방울 설정`} title="방울 설정"
      aria-haspopup="dialog" aria-expanded={!!anchor}
      onClick={e => {
        if (anchor) close();
        else {
          // As wide as the list column, so the popover stays inside the panel instead of covering the activity rail.
          const pane = e.currentTarget.closest('.side-pane');
          setWidth(Math.max(200, (pane?.clientWidth ?? 248) - 12)); setPage('main'); setAnchor(e.currentTarget);
        }
      }}><MoreIcon /></button>
    {anchor && <Popover anchor={anchor} align="right" minWidth={width} maxWidth={width} focusWithin adaptive onClose={() => close()}>
      <DropSettingsPanel project={project} sections={data.sections} choices={choices} busy={running.includes(project.id)} page={page}
        engine={chosenEngine(settings.engine, project)} current={conversationEngine(settings.engine, project)}
        onPage={setPage} onDone={() => close(true)} onAsk={onAsk} onChooseModel={chooseModel}
        onRename={name => { renameSession(project.id, name); close(true); }}
        onMove={sectionId => { moveSession(project.id, sectionId); close(true); }}
        onAddSection={name => { moveSession(project.id, addSection(name)); close(true); }}
        onDelete={() => deleteSession(project.id)} />
    </Popover>}
  </>;
}

function SubHead({ title, onBack }: { title: string; onBack: () => void }) {
  return <header className="drop-settings-sub">
    <button type="button" className="iconbtn" aria-label="방울 설정으로 돌아가기" onClick={onBack}><BackIcon /></button>
    <h2>{title}</h2>
  </header>;
}

export interface DropSettingsPanelProps {
  project: Project;
  sections: Section[];
  choices: Choice[];
  /** The model new conversations in this Drop use. */
  engine: Provider | null;
  /** The model an ongoing conversation keeps, even after the choice changes. */
  current: Provider | null;
  /** A request is running in this Drop, so removing it also stops that work. */
  busy: boolean;
  page: SettingsPage;
  onPage: (page: SettingsPage) => void;
  onDone: () => void;
  onAsk: (ask: Ask) => void;
  onRename: (name: string) => void;
  onMove: (sectionId: string) => void;
  onAddSection: (name: string) => void;
  onChooseModel: (choice: Choice) => Promise<void>;
  onDelete: () => void;
}

/** 이름 · 섹션 · 모델은 한 단계 안에서 고르고, 폴더와 삭제는 첫 화면 아래에 둔다. */
export function DropSettingsPanel({ project, sections, choices, engine, current, busy, page, onPage, onDone, onAsk, onRename, onMove, onAddSection, onChooseModel, onDelete }: DropSettingsPanelProps) {
  const body = useRef<HTMLElement>(null);
  const previous = useRef<SettingsPage>('main');
  const [adding, setAdding] = useState(false);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState('');
  const section = sections.find(s => s.id === project.sectionId);
  const selected = project.engine ?? 'inherit';
  // A page change replaces the focused control, so move focus with it: into the new page, or back to its row.
  useLayoutEffect(() => {
    const root = body.current;
    if (!root) return;
    const target = page === 'main' ? root.querySelector<HTMLElement>('[data-page="' + previous.current + '"]')
      : root.querySelector<HTMLElement>('[data-autofocus]');
    previous.current = page;
    target?.focus({ preventScroll: true });
  }, [page]);
  const choose = async (choice: Choice) => {
    if (choice.disabled || saving) return;
    setSaving(true); setNotice('');
    try { await onChooseModel(choice); }
    catch { setNotice('모델 설정을 저장하지 못했어요. 다시 선택해 주세요.'); }
    finally { setSaving(false); }
  };
  const remove = () => {
    onDone();
    onAsk({ message: (busy ? '진행 중인 작업이 중지됩니다. ' : '') +
      '‘' + project.name + '’ 방울과 대화 기록을 삭제할까요? 폴더와 파일은 남습니다.', yes: '삭제', onYes: onDelete });
  };
  const name = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const value = String(new FormData(event.currentTarget).get('name') ?? '').trim();
    if (value) onRename(value);
  };
  const add = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const value = String(new FormData(event.currentTarget).get('name') ?? '').trim();
    if (value) onAddSection(value);
  };
  return <section ref={body} className="drop-settings" role="dialog" aria-label={project.name + ' 방울 설정'}>
    {page === 'main' && <>
      <header className="drop-settings-head">
        <ProjectMark space={project} size={19} /><h2>{project.name}</h2>
        <button type="button" className="iconbtn" aria-label="방울 설정 닫기" onClick={onDone}><CloseIcon /></button>
      </header>
      <button type="button" className="drop-settings-row" data-page="name" data-popover-focus onClick={() => onPage('name')}>
        <span>이름</span><b>{project.name}</b><ChevronIcon />
      </button>
      <button type="button" className="drop-settings-row" data-page="section" onClick={() => { setAdding(false); onPage('section'); }}>
        <span>섹션</span><b>{section?.name ?? '없음'}</b><ChevronIcon />
      </button>
      <button type="button" className="drop-settings-row" data-page="model" onClick={() => { setNotice(''); onPage('model'); }}>
        <span>모델</span><b>{engine ? providerName(engine) : '선택 안 함'}</b><ChevronIcon />
      </button>
      <div className="drop-settings-sep" />
      {inTauri && <button type="button" className="drop-settings-action" title={project.dir}
        onClick={() => { onDone(); void openPath(project.dir); }}><FolderIcon />폴더 열기</button>}
      <button type="button" className="drop-settings-action danger" onClick={remove}><TrashIcon />방울 삭제</button>
    </>}
    {page === 'name' && <>
      <SubHead title="이름 바꾸기" onBack={() => onPage('main')} />
      <form className="drop-settings-form" onSubmit={name}>
        <input name="name" autoFocus onFocus={e => e.currentTarget.select()} aria-label="방울 이름" defaultValue={project.name} required />
        <button type="button" onClick={() => onPage('main')}>취소</button>
        <button type="submit" className="primary">저장</button>
      </form>
    </>}
    {page === 'section' && <>
      <SubHead title="섹션으로 이동" onBack={() => onPage('main')} />
      <div className="drop-settings-options" role="menu" aria-label="섹션" onKeyDown={moveFocus}>
        {sections.map((s, i) => {
          const checked = s.id === project.sectionId;
          return <button key={s.id} type="button" className="drop-settings-option" role="menuitemradio" aria-checked={checked}
            data-autofocus={i === 0 || undefined} onClick={() => { if (checked) onDone(); else onMove(s.id); }}>
            <span className="drop-settings-mark">{checked && <SettingTick />}</span>{s.name}
          </button>;
        })}
        {adding ? <form className="drop-settings-form drop-settings-new" onSubmit={add}>
          <input name="name" autoFocus aria-label="새 섹션 이름" placeholder="새 섹션 이름" required />
          <button type="button" onClick={() => setAdding(false)}>취소</button>
          <button type="submit" className="primary">추가</button>
        </form> : <button type="button" className="drop-settings-option" data-autofocus={!sections.length || undefined}
          onClick={() => setAdding(true)}><span className="drop-settings-mark"><PlusIcon /></span>새 섹션</button>}
      </div>
    </>}
    {page === 'model' && <>
      <SubHead title="모델" onBack={() => { setNotice(''); onPage('main'); }} />
      <div className="engine-picker">
        {current && current !== engine && <p>이어가는 대화는 {providerName(current)}로 이어가고, 바꾼 모델은 새 대화부터 적용돼요.</p>}
        <div className="engine-picker-options" role="menu" aria-label="모델 선택" onKeyDown={moveFocus}>
          {choices.map((choice, i) => {
            const checked = selected === choice.id;
            return <button key={choice.id} type="button" className="engine-card" role="menuitemradio" aria-checked={checked}
              aria-current={checked || undefined} data-picked={checked || undefined} data-autofocus={i === 0 || undefined}
              disabled={choice.disabled || saving} onClick={() => void choose(choice)}><ChoiceText choice={choice} checked={checked} /></button>;
          })}
        </div>
        {notice && <p role="alert">{notice}</p>}
      </div>
    </>}
  </section>;
}
