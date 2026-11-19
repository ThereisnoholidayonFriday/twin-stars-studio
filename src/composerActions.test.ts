import { describe, expect, it } from 'vitest';
import { composerActions, composerRoute, restoredComposerAction } from './composerActions';
import { readFileSync } from 'node:fs';
describe('explicit workbench operation contract', () => {
  it('restores valid intent and defaults legacy or malformed sessions to chat', () => {
    for (const value of [undefined, null, '', 'delete', {}]) expect(restoredComposerAction(value)).toBe('chat');
    expect(restoredComposerAction('workflow')).toBe('workflow');
  });
  it('offers four mutually exclusive language entries', () => {
    expect(composerActions.map(a => a.id)).toEqual(['chat','image','workflow','command']);
    expect(new Set(composerActions.map(a => a.label)).size).toBe(4);
  });
  it.each(['chat','image','workflow','command'] as const)('dispatches only the selected %s operation', action => {
    expect(composerRoute(action)).toBe(action);
  });
  it.each(['chat','image','workflow','command'] as const)('replay ignores current %s entry', action => {
    expect(composerRoute(action, {image:true})).toBe('image');
    expect(composerRoute(action, {image:false})).toBe('chat');
  });
  it('wires the actual handler without keyword workflow or folder dispatch', () => {
    const source=readFileSync('src/components/Workbench.tsx','utf8');
    const handler=source.slice(source.indexOf('  async function sendMessage('), source.indexOf('    if (workflow) {',source.indexOf('  async function sendMessage(')));
    expect(handler).toContain('composerRoute(composerAction, replay)');
    expect(handler).toContain('if (route === "command")');
    expect(handler).toContain('const workflow = route === "workflow"');
    expect(handler).not.toContain('wantsProjectWorkflow');
    expect(handler).not.toContain('localFolderPath');
    expect(source).toContain('onClick={() => void linkFolder()}');
  });
});
