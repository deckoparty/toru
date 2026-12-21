import { useRef, useState } from 'react';
import { agentName, colorChoices, DEFAULT_PROFILE, MAX_AGENT_NAME, readAgentProfile, sanitizeAgentName, SHAPES, type AgentProfile } from '../lib/persona';
import { PersonalAgent } from './PersonalAgent';
import { SettingSwitch, SettingTick } from './SettingControls';
import './AgentSettings.css';

export function AgentSettings({ profile, save, close }: { profile: AgentProfile; save: (agent: AgentProfile) => void; close: () => void }) {
  const [draft, setDraft] = useState(profile);
  const [notice, setNotice] = useState('');
  const nameField = useRef<HTMLInputElement>(null);
  const ready = readAgentProfile(draft);
  const invalid = draft.name.trim() && !sanitizeAgentName(draft.name);
  const changed = JSON.stringify(ready) !== JSON.stringify(profile);
  const update = (patch: Partial<AgentProfile>) => { setDraft(d => ({ ...d, ...patch })); setNotice(''); };
  return <form className="agent-settings" onSubmit={e => {
    e.preventDefault();
    if (invalid) { setNotice('이름은 글자나 숫자로 적어 주세요.'); return; }
    if (!changed) return;
    try { save(ready); setDraft(ready); setNotice('저장했어요.'); nameField.current?.focus({ preventScroll: true }); }
    catch { setNotice('설정을 저장하지 못했어요. 다시 시도해 주세요.'); }
  }}>
    <div className="agent-form-body">
    <h4>내 에이전트</h4>
    <div className="agent-profile-grid">
      <div className="agent-profile-controls">
        <label htmlFor="persona-name" className="agent-field-label">이름</label>
        <div className="agent-input">
          <input ref={nameField} id="persona-name" autoComplete="off" maxLength={64} placeholder={DEFAULT_PROFILE.name} value={draft.name}
            onChange={e => update({ name: e.target.value })} aria-describedby="persona-limit" />
          <small id="persona-limit">{MAX_AGENT_NAME}자까지</small>
        </div>
        <fieldset className="agent-shapes">
          <legend>덱코랜드 캐릭터</legend>
          <div>
            {SHAPES.map(shape => <label key={shape.id} data-on={draft.shape === shape.id || undefined}>
              <input className="agent-plain-radio" type="radio" name="agent-shape" checked={draft.shape === shape.id}
                onChange={() => update({ shape: shape.id })} />
              <PersonalAgent profile={{ ...ready, shape: shape.id, color: 'original' }} size="option" />
              <span>{shape.label}</span>
              <SettingTick className="agent-shape-check" />
            </label>)}
          </div>
        </fieldset>
        <fieldset className="agent-palette">
          <legend>색상</legend>
          <div>
            {colorChoices(ready.shape).map(color => <label key={color.id} data-on={draft.color === color.id || undefined} title={color.label}>
              <input className="agent-plain-radio" type="radio" name="agent-color" checked={draft.color === color.id}
                onChange={() => update({ color: color.id })} aria-label={color.label} />
              <span className="agent-color" style={{ background: color.body }} aria-hidden="true">
                <SettingTick className="agent-swatch-check" />
              </span>
            </label>)}
          </div>
        </fieldset>
        <SettingSwitch className="agent-motion" title="움직임과 마우스 반응" checked={draft.motion}
          onChange={motion => update({ motion })} />
      </div>
      <div className="agent-profile-preview" aria-label="에이전트 미리보기">
        <PersonalAgent profile={ready} size="preview" reactive />
        <b>{agentName(ready)}</b>
      </div>
    </div>
    </div>
    <div className="agent-settings-actions">
      <span role="status">{notice}</span>
      <button type="button" className="agent-reset" onClick={() => { setDraft({ ...DEFAULT_PROFILE }); setNotice(''); }}
        disabled={JSON.stringify(draft) === JSON.stringify(DEFAULT_PROFILE)}>기본으로</button>
      <button type="button" className="agent-dismiss" onClick={close}>닫기</button>
      <button type="submit" className="primary" disabled={!changed && !invalid}>저장</button>
    </div>
  </form>;
}
