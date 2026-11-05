import { expect, it } from "vitest";
import type { ModelConfig, Persona } from "./types";
function initialState() {
  const models: ModelConfig[] = ["a", "b"].map((id) => ({
    id,
    name: `成员${id}`,
    modelId: id,
    provider: "test",
    baseUrl: "http://localhost/v1",
    capabilities: ["text"],
    status: "unverified",
    concurrency: 1,
  }));
  const personas: Persona[] = [
    {
      id: "persona",
      name: "策划",
      role: "分析",
      tone: "",
      avatar: "",
      color: "",
      modelId: "a",
      enabled: true,
    },
  ];
  return { models, personas };
}
import { projectChatActors } from "./projectChat";
it("quick call uses only the selected model unless others are explicitly mentioned", () => {
  const s = initialState(),
    [m, n] = s.models;
  const options = {
    models: s.models,
    personas: [],
    activeModelId: m.id,
    participantModelIds: [m.id, n.id],
    scope: "current" as const,
  };
  expect(
    projectChatActors({ ...options, text: "分析产品" }).map((a) => a.modelId),
  ).toEqual([m.id]);
  expect(
    projectChatActors({ ...options, text: `@${n.name} 一起分析` }).map(
      (a) => a.modelId,
    ),
  ).toEqual([m.id, n.id]);
  expect(
    projectChatActors({ ...options, scope: "team", text: "分析产品" }).map(
      (a) => a.modelId,
    ),
  ).toEqual([m.id, n.id]);
});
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
