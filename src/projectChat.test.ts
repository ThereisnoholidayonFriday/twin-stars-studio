import { expect, it } from "vitest";
import { initialState } from "./data";
import { projectChatActors } from "./projectChat";
it("routes mentions and project members as separate actors while deduplicating repeated models", () => {
  const s = initialState();
  const m = s.models[0],
    n = s.models[1];
  const actors = projectChatActors({
    text: `@${n.name} 参与`,
    models: s.models,
    personas: s.personas,
    activeModelId: m.id,
    participantModelIds: [m.id, n.id],
  });
  expect(actors.map((a) => a.modelId)).toEqual([m.id, n.id]);
});
it("treats model names as literal text and ignores disabled identities", () => {
  const s = initialState();
  const model = { ...s.models[0], id: "custom", name: "模型[+].1" };
  const actors = projectChatActors({
    text: `@模型[+].1，分析 @${s.personas[0].name}`,
    models: [s.models[0], model],
    activeModelId: s.models[0].id,
    personas: [{ ...s.personas[0], enabled: false }],
  });
  expect(actors.map((a) => a.id)).toEqual([
    `model:${s.models[0].id}`,
    "model:custom",
  ]);
});
