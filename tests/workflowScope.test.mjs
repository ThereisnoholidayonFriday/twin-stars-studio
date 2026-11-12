import { expect, it } from 'vitest';
import { researchStopRequested } from '../desktop/workflow-scope.cjs';
it.each(['先测试从启动完整流程到市场与视觉研究步骤能不能跑通', '只运行到市场研究', '检查从读取到研究阶段是否跑通', '先到研究阶段为止'])('respects an explicit research boundary: %s', prompt => expect(researchStopRequested(prompt)).toBe(true));
it.each(['按图需启动完整流程', '不要只测试到研究', '无需测试到研究', '从资料到研究再到生成，完成全部流程', '解释一下从开始到市场研究的流程'])('does not invent a stopping instruction: %s', prompt => expect(researchStopRequested(prompt)).toBe(false));
