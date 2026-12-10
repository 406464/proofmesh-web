import { describe, expect, it } from 'vitest';
import { inviteHash, parseConsoleRoute, taskHash } from '../src/core/router';

describe('console routing', () => {
  it('defaults to the live view', () => {
    expect(parseConsoleRoute('')).toMatchObject({ tab: 'live', sub: '' });
    expect(parseConsoleRoute('#')).toMatchObject({ tab: 'live' });
  });

  it('maps every destination', () => {
    for (const tab of ['live', 'workbench', 'invite', 'admin']) {
      expect(parseConsoleRoute(`#${tab}`).tab).toBe(tab);
    }
  });

  it('keeps live section ids as the sub route', () => {
    expect(parseConsoleRoute('#live/task-progress')).toMatchObject({
      tab: 'live',
      sub: 'task-progress',
    });
    expect(parseConsoleRoute('#live/tiers')).toMatchObject({ tab: 'live', sub: 'tiers' });
  });

  it('decodes workbench task ids', () => {
    const hash = taskHash('L-task-001/2');
    expect(hash).toBe('#workbench/L-task-001%2F2');
    expect(parseConsoleRoute(hash)).toMatchObject({ tab: 'workbench', sub: 'L-task-001/2' });
  });

  it('parses the invite fragment query', () => {
    const route = parseConsoleRoute('#invite?code=abc123&scope=planner');
    expect(route.tab).toBe('invite');
    expect(route.inviteQuery?.get('code')).toBe('abc123');
    expect(route.inviteQuery?.get('scope')).toBe('planner');
    expect(inviteHash('abc123', 'prover')).toBe('#invite?code=abc123&scope=prover');
    expect(inviteHash()).toBe('#invite');
  });

  it('falls back to the admin view for the /admin path without a hash', () => {
    expect(parseConsoleRoute('', '/admin')).toMatchObject({ tab: 'admin' });
  });

  it('survives malformed escapes', () => {
    expect(parseConsoleRoute('#workbench/%E0%A4%A').sub).toBe('%E0%A4%A');
  });
});
