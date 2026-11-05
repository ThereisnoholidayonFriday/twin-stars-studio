const path = require("node:path");
const fs = require("node:fs");
const manifest = require("./semantic-model.json");
let extractor,
  pending,
  queue = Promise.resolve();
async function encode(texts, query = false) {
  const job = queue
    .catch(() => {})
    .then(async () => {
      if (!extractor) {
        const { env, pipeline } = await import("@huggingface/transformers");
        env.allowRemoteModels = false;
        env.useBrowserCache = false;
        const bundled = path.join(
          process.resourcesPath || path.resolve(__dirname, "../.."),
          "semantic-model",
        );
        const model = fs.existsSync(path.join(bundled, "config.json"))
          ? bundled
          : path.join(__dirname, "../resources/semantic-model");
        if (!fs.existsSync(path.join(model, "onnx/model_quantized.onnx")))
          throw new Error(
            "本机语义模型缺失，请重新安装完整版本。关键词搜索仍可使用。",
          );
        pending ||= pipeline("feature-extraction", model, {
          dtype: "q8",
          device: "cpu",
          local_files_only: true,
          session_options: { intraOpNumThreads: 2, interOpNumThreads: 1 },
        });
        try {
          extractor = await pending;
        } catch (e) {
          pending = undefined;
          throw e;
        }
      }
      const output = await extractor(
        texts.map((t) => `${query ? "query" : "passage"}: ${t}`),
        { pooling: "mean", normalize: true, truncation: true, max_length: 512 },
      );
      return output.tolist();
    });
  queue = job;
  return job;
}
async function close() {
  await queue.catch(() => {});
  await extractor?.dispose();
  extractor = pending = undefined;
}
module.exports = {
  encode,
  close,
  modelKey: `${manifest.model}@${manifest.revision}:q8:chunks-v1`,
  dimensions: manifest.dimensions,
};
