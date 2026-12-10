export type Tone = 'ok' | 'warn' | 'bad' | 'accent' | 'muted';

export const STATE_TONES: Record<string, Tone> = {
  VERIFIED: 'ok',
  LEASED: 'accent',
  OPEN: 'muted',
  DECOMPOSED: 'muted',
  NEEDS_REPLAN: 'warn',
  PRUNED: 'bad',
};
