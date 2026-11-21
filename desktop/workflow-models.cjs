const path = require("node:path");
const { atomic, read } = require("./service-storage.cjs");
const { uuid, stamp, identifier } = require("./workflow-store.cjs");
function createWorkflowModels({ profile, credentials, forward }) {
  const root = path.join(profile, "file-workspace", "calls");
  const modelService = require("./studio-models.cjs").createStudioModels(
    credentials,
    forward,
  );
  async function invoke({
    projectId,
    taskId,
    model,
    action,
    payload,
    signal,
    callId = uuid(),
    progress,
  }) {
    const file = path.join(root, identifier(callId) + ".json");
    if (await read(file))
      throw new Error("该请求已有记录，请核对结果，不能重复提交");
    const record = {
      id: callId,
      projectId,
      taskId,
      modelId: model.id,
      action,
      startedAt: stamp(),
      status: "requesting",
    };
    await atomic(file, record);
    let tail = Promise.resolve();
    const report = (event) => {
      tail = tail.then(async () => {
        if (event.taskId) record.providerTaskId = event.taskId;
        record.progress = event.stage || event.label;
        await atomic(file, record);
        await progress?.(event);
      });
      return tail;
    };
    try {
      const result =
        action === "text"
          ? {
              ok: true,
              text: await modelService.text(
                model,
                payload.prompt,
                payload.images || [],
                signal,
                payload.system,
                report,
                {},
                { singleAttempt: true },
              ),
            }
          : await modelService.call(model, "image", payload, signal, report);
      await tail;
      record.status = "completed";
      record.finishedAt = stamp();
      record.result = result;
      if (result.taskId) record.providerTaskId = result.taskId;
      await atomic(file, record);
      return result;
    } catch (error) {
      await tail.catch(() => {});
      record.status =
        action === "image" &&
        (!error.httpStatus || error.httpStatus >= 500 || record.providerTaskId)
          ? "unknown"
          : "failed";
      record.error = error.message;
      record.finishedAt = stamp();
      record.providerTaskId ||= error.taskId;
      await atomic(file, record);
      throw Object.assign(error, {
        callId,
        outcome: record.status,
        providerTaskId: record.providerTaskId,
      });
    }
  }
  async function reconcile(callId, model) {
    const file = path.join(root, identifier(callId) + ".json"),
      call = await read(file);
    if (!call) throw new Error("调用记录不存在");
    if (call.status === "completed") return call.result;
    if (!call.providerTaskId)
      throw new Error(
        "服务商未返回可查询编号，请先核对服务商记录；不会自动重发",
      );
    const result = await modelService.query(model, call.providerTaskId);
    if (result.status === "completed") {
      call.result = {
        ok: true,
        images: result.images,
        taskId: call.providerTaskId,
      };
      call.status = "completed";
    } else if (result.status === "failed") call.status = "failed";
    await atomic(file, call);
    return call.result || { ok: false, status: result.status };
  }
  return {
    invoke,
    reconcile,
    record: (id) => read(path.join(root, identifier(id) + ".json")),
  };
}
module.exports = { createWorkflowModels };
