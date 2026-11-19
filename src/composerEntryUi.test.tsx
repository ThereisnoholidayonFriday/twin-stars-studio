import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import WorkbenchImageControls from './components/WorkbenchImageControls';
import { workbenchImageSettings } from './workbenchImageSettings';
describe('explicit image entry controls', () => {
  it('shows only parameters when operation is selected by the entry navigation', () => {
    const html = renderToStaticMarkup(<WorkbenchImageControls parametersOnly value={workbenchImageSettings({enabled:true})} disabled={false} onChange={() => {}} />);
    expect(html).toContain('图片生成参数');
    expect(html).not.toContain('本次任务');
    expect(html).not.toContain('wb-image-toggle');
  });
  it('preserves the legacy standalone selector for other callers', () => {
    const html = renderToStaticMarkup(<WorkbenchImageControls value={workbenchImageSettings({enabled:false})} disabled={false} onChange={() => {}} />);
    expect(html).toContain('本次任务');
    expect(html).toContain('生成图片');
  });
});
