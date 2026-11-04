import type { ModelConfig, Persona } from "./types";
export type ChatActor = {
  id: string;
  name: string;
  modelId: string;
  role: string;
};
function hasMention(text: string, name: string) {
  const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`@${escaped}(?=$|[\\s，,。！!？?：:])`, "u").test(text);
}
export function projectChatActors({
  text,
  models,
  personas,
  activeModelId,
  personaId,
  participantModelIds = [],
  scope = "team",
}: {
  text: string;
  models: ModelConfig[];
  personas: Persona[];
  activeModelId?: string;
  personaId?: string;
  participantModelIds?: string[];
  scope?: "current" | "team";
}): ChatActor[] {
  const result: ChatActor[] = [];
  const addModel = (id: string) => {
    const model = models.find((model) => model.id === id);
    if (model && !result.some((actor) => actor.id === `model:${id}`))
      result.push({
        id: `model:${id}`,
        name: model.name,
        modelId: id,
        role: model.provider,
      });
  };
  const addPersona = (id: string) => {
    const persona = personas.find(
      (persona) => persona.id === id && persona.enabled,
    );
    if (
      persona &&
      models.some((model) => model.id === persona.modelId) &&
      !result.some((actor) => actor.id === id)
    )
      result.push({
        id: persona.id,
        name: persona.name,
        modelId: persona.modelId,
        role: persona.role,
      });
  };
  if (activeModelId) addModel(activeModelId);
  else if (personaId) addPersona(personaId);
  for (const id of scope === "team" ? participantModelIds : [])
    if (!result.some((actor) => actor.modelId === id)) addModel(id);
  for (const persona of personas)
    if (hasMention(text, persona.name)) addPersona(persona.id);
  for (const model of models)
    if (hasMention(text, model.name)) addModel(model.id);
  if (!result.length && models[0]) addModel(models[0].id);
  return result;
}
