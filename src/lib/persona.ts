import { AGENT_NAME } from './names';

/** Identity belongs to the user, not to the process that executed a turn. */
export const SHAPES = [
  { id: 'round', label: '덱코', original: '#df6351', eyeLine: 59.79 },
  { id: 'wave', label: '물결형', original: '#e9ad52', eyeLine: 61.16 },
  { id: 'flat', label: '납작형', original: '#8fa65b', eyeLine: 65.03 },
  { id: 'drop', label: '물방울형', original: '#65beae', eyeLine: 56.91 },
  { id: 'perk', label: '쫑긋형', original: '#eea466', eyeLine: 60.07 },
  { id: 'ray', label: '가오리형', original: '#688fd6', eyeLine: 62.28 },
] as const;
export type AgentShape = (typeof SHAPES)[number]['id'];

export const DYES = [
  { id: 'coral', label: '살구', body: '#ef926e' }, { id: 'sage', label: '새잎', body: '#a6c9a5' },
  { id: 'lilac', label: '라일락', body: '#beaedd' }, { id: 'water', label: '물빛', body: '#98c4d7' },
  { id: 'honey', label: '꿀빛', body: '#e7bf76' }, { id: 'chalk', label: '분필', body: '#e4dace' },
] as const;
export type AgentColor = 'original' | (typeof DYES)[number]['id'];
export const shapeFor = (shape: AgentShape) => SHAPES.find(s => s.id === shape) ?? SHAPES[0];
export const colorChoices = (shape: AgentShape) => [{ id: 'original' as const, label: '게임 기본색', body: shapeFor(shape).original }, ...DYES];
export const colorFor = (agent: Pick<AgentProfile, 'shape' | 'color'>) =>
  DYES.find(c => c.id === agent.color)?.body ?? shapeFor(agent.shape).original;
export type AgentMood = 'rest' | 'working' | 'attention';

export interface AgentProfile {
  name: string;
  shape: AgentShape;
  color: AgentColor;
  motion: boolean;
}
export const DEFAULT_PROFILE: AgentProfile = { name: AGENT_NAME, shape: 'drop', color: 'original', motion: true };
export const agentName = (agent: AgentProfile) => agent.name || DEFAULT_PROFILE.name;

const characters = new Intl.Segmenter('ko', { granularity: 'grapheme' });
export const MAX_AGENT_NAME = 16;
export function sanitizeAgentName(value: string) {
  const safe = value.normalize('NFC').replace(/[^\p{L}\p{M}\p{N} _.'·-]/gu, '').replace(/ +/g, ' ').trim();
  return [...characters.segment(safe)].slice(0, MAX_AGENT_NAME).map(g => g.segment).join('').trim();
}

export function readAgentProfile(value: unknown): AgentProfile {
  if (typeof value !== 'object' || !value) return { ...DEFAULT_PROFILE };
  const { name, shape, color, motion } = value as Record<string, unknown>;
  // The four early Space shapes retain their choices; only the fictional seed
  // is replaced with the visually closest official Decko. Its dye is retained.
  const canonical = shape === 'seed' ? 'flat' : SHAPES.find(s => s.id === shape)?.id;
  return {
    name: (typeof name === 'string' ? sanitizeAgentName(name) : '') || DEFAULT_PROFILE.name,
    shape: canonical ?? DEFAULT_PROFILE.shape,
    color: DYES.find(c => c.id === color)?.id ?? 'original',
    motion: motion !== false,
  };
}
