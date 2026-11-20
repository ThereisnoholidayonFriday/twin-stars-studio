import fs from 'node:fs/promises';
import path from 'node:path';
import sharp from 'sharp';
import './offlineOcrFixture.mjs';
import { fingerprint } from '../desktop/skill-runner.cjs';
export const user = { type: 'user_message', reference: 'test-ui:click', quote: 'Synthetic test only: approve this exact scope' };
export const stamp = value => ({ schema_version: '6.0', project_id: 'test-project', ...value });
export const template = async name => JSON.parse(await fs.readFile(path.resolve('resources/skills', name), 'utf8'));
export async function fixture(controller, runId) {
  await controller.command(runId, 'init', undefined, { projectId: 'test-project' });
  const png = await sharp({ create: { width: 128, height: 128, channels: 3, background: '#6497aa' } }).png().toBuffer();
  const image = await controller.write(runId, 'inputs/product.png', png);
  const policy = (await controller.snapshot(runId)).controls.policy;
  const choices = { grade: 'B', generation_route: 'model_api', sample_mode: 'single', mobile_enabled: false, source_export: { enabled: false, formats: [], asset_ids: [] } };
  policy.studio_adapter_version = 1;
  Object.assign(policy.commercial_workflow, choices, { document_grade_gap: 'no_document', confirmation: { source: user, choices } });
  policy.output_contracts = [{ output_contract_id: 'square', width: 128, height: 128, format: 'PNG' }];
  const directions = stamp({ directions: ['D1', 'D2', 'D3'].map((direction_id, i) => ({
    direction_id, core_concept: ['静物聚焦', '生活场景', '细节特写'][i], visual_organization: ['居中', '对角线', '分区'][i], photography_or_expression: ['棚拍', '场景纪实', '微距'][i],
    style_rules: { lighting: '侧向柔光', color: '自然色彩', materials: '真实材质', layout: '留白分区' }, set_rhythm: '主体与细节交替', protected_items: ['产品形状'],
    selected_concept_id: direction_id + '-C1', candidates: [{ concept_id: direction_id + '-C1', product_fit: '凸显形状', audience_or_brand_goal: '清晰辨认产品', visual_without_title: '轮廓清晰', distinctive_expression: '明确取景', decision_reason: '可观察的差异' }],
    design_controls: { version: 1, design_read: '测试画布', dials: Object.fromEntries(['composition_variance', 'visual_energy', 'information_density'].map(k => [k, { value: 4, observable_target: '主次清楚，四周留白' }])) },
  })) });
  directions.outline_confirmation = { source: user, directions_sha256: fingerprint(directions.directions) };
  const plan = stamp({ status: 'draft', assets: ['D1', 'D2', 'D3'].flatMap(direction_id => [0, 1].map(index => ({
    asset_id: direction_id + '-' + index, logical_asset_id: 'logical-' + direction_id + '-' + index, direction_id, requirement_ids: ['R1'], purpose: 'product', research_question_ids: ['Q1'], output_contract_id: 'square', width: 128, height: 128, format: 'PNG', sample_role: index ? null : 'hero', product_view_id: 'V1', visible_copy_ids: [], brand_asset_ids: [], cast_mode: 'none', source_strategy: 'integrated_full_canvas', prompt_source_revision_id: 'PR-0001', creative_controls: { design: { pattern_id: 'subject_focus', layout_targets: '产品居中，留白清晰' } },
  }))) });
  const controls = {
    policy, directions, plan,
    product_master: stamp({ evidence_views: [{ view_id: 'V1', ...image }], facts: [], invariants: ['保持蓝色方形'], evidence_sources: [] }),
    requirements: stamp({ requirements: [{ requirement_id: 'R1', origin: 'user_message', source: { path: 'user:task', locator: 'message', quote: '制作两张 128×128 PNG 测试图' }, status: 'confirmed', text: '制作两张 128×128 PNG 测试图' }] }),
    copy_master: stamp({ entries: [] }), typography: stamp({ profiles: [] }),
    research: stamp({ sources: [{ source_id: 'S1', ...image, accessed_at: '2026-11-04T00:00:00Z', observation: '合成测试图蓝色方形' }], coverage: [{ question_id: 'Q1', topic: '形状', status: 'supported', evidence_ids: ['S1'] }] }),
    aesthetics: stamp({ references: ['positive', 'negative'].map(kind => ({ reference_id: kind, kind, source_id: 'S1', observation: '测试图仅用于校验流程', design_implication: '观察边缘', inspection_method: 'actual_image_inspection', inspected_image: image })), rubric: [{ criterion: '轮廓', observable_target: '完整', reference_ids: ['positive', 'negative'] }] }),
  };
  return { controls, choices, png, image };
}
export async function compileFixture(controller, runId) {
  const { controls } = await controller.effective(runId);
  await controller.command(runId, 'bind-bundle', await promptFixture(controls));
  const result = await controller.compile(runId);
  await controller.command(runId, 'bind-bundle', { prompt_package: result });
  const evidence = await controller.write(runId, 'inputs/capability.json', { synthetic: true, tool: 'test-provider' });
  await controller.command(runId, 'bind-bundle', { preflight: stamp({ status: 'pass', execution_engine: 'studio_model_api', tool_capability_evidence: { observed_at: '2026-11-04T00:00:00Z', tool_name: 'test-provider', reference_inputs_verified: true, evidence_path: evidence.path, sha256: evidence.sha256 }, outputs: [{ output_contract_id: 'square', target_width: 128, target_height: 128, target_format: 'PNG', native_size: [128, 128], transform: 'none', typography_risk: 'low' }] }) });
  return result;
}
export async function promptFixture(controls) {
  const ids = controls.plan.assets.map(a => a.asset_id);
  const source = await template('commerce-visual-strategy/references/prompt-source-v6.template.json');
  source.project_id = 'test-project';
  source.locked_control_hashes = Object.fromEntries(['product_master', 'requirements', 'policy', 'research', 'aesthetics', 'directions', 'copy_master', 'typography'].map(role => [role, fingerprint(controls[role])]));
  source.base_prompt_sections = Object.fromEntries(source.prompt_section_order.map(section => [section, '完整生成蓝色方形主体，保持真实轮廓、自然光影和留白，无文字无标志。']));
  source.direction_layers = Object.fromEntries(['D1', 'D2', 'D3'].map(d => [d, { prompt_sections: { 构图与镜头: d + '方向明确取景，保持产品完整。' } }]));
  source.asset_layers = controls.plan.assets.map(a => ({ asset_layer_id: 'L-' + a.asset_id, asset_id: a.asset_id, direction_id: a.direction_id, effective_revision_id: 'PR-0001', prompt_sections: { 尺寸与安全区: '输出128×128像素PNG，产品完整留边。' } }));
  const draft = await template('commerce-visual-strategy/references/model-prompt-package-v6.template.json');
  draft.project_id = 'test-project'; draft.assets = ids.map(asset_id => ({ asset_id }));
  return { prompt_source: source, revision_ledger: stamp({ current_revision_id: 'PR-0001', revisions: [{ revision_id: 'PR-0001', reason: 'test', affected_asset_ids: ids, protected_elements: ['产品'], changed_controls: [], approval_ref: user.reference }] }), prompt_package: draft };
}
