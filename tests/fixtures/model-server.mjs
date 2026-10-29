// Local QA contract fixture. No real model, credentials, or paid calls.
import { createServer } from "node:http";
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
const png =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a3ioAAAAASUVORK5CYII=";
const resultPng = process.env.STUDIO_QA_IMAGE
  ? readFileSync(process.env.STUDIO_QA_IMAGE).toString("base64")
  : png;
const server = createServer(async (req, res) => {
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  if (req.url === "/qa-result.png") {
    res.writeHead(200, { "Content-Type": "image/png" });
    res.end(Buffer.from(resultPng, "base64"));
    return;
  }
  if (req.url === "/v1/images/edits") {
    const form = await new Request("http://127.0.0.1", {
      method: "POST",
      headers: { "content-type": req.headers["content-type"] },
      body: Buffer.concat(chunks),
    }).formData();
    const images = [...form.getAll("image"), ...form.getAll("image[]")];
    console.log(
      JSON.stringify({
        action: "edit",
        imageCount: images.length,
        hashes: await Promise.all(
          images.map(async (image) =>
            createHash("sha256")
              .update(Buffer.from(await image.arrayBuffer()))
              .digest("hex"),
          ),
        ),
      }),
    );
    res.setHeader("Content-Type", "application/json");
    if (!images.length || !form.get("prompt")) {
      res.writeHead(400);
      res.end(
        JSON.stringify({ error: "Missing original image or edit prompt" }),
      );
      return;
    }
    res.end(JSON.stringify({ data: [{ b64_json: resultPng }] }));
    return;
  }
  let body = {};
  try {
    body = JSON.parse(Buffer.concat(chunks).toString());
  } catch {}
  res.setHeader("Content-Type", "application/json");
  if (req.headers.authorization === "Bearer invalid") {
    res.writeHead(401);
    res.end(JSON.stringify({ error: "invalid test key" }));
    return;
  }
  if (body.model === "qa-slow")
    await new Promise((resolve) => setTimeout(resolve, 6000));
  if (req.url === "/v1/models")
    res.end(
      JSON.stringify({
        data: [{ id: "qa-text" }, { id: "qa-image" }, { id: "qa-slow" }],
      }),
    );
  else if (req.url === "/v1/chat/completions")
    res.end(
      JSON.stringify({
        choices: [
          {
            message: {
              content: `本机 QA 测试服务已收到 ${body.messages?.flatMap((m) => (Array.isArray(m.content) ? m.content : [])).filter((p) => p.type === "image_url").length || 0} 张引用图片。这是测试响应，不是真实模型生成。`,
            },
          },
        ],
        usage: { completion_tokens: 24 },
      }),
    );
  else if (req.url === "/v1/images/generations")
    res.end(JSON.stringify({ data: [{ b64_json: resultPng }] }));
  else {
    res.writeHead(404);
    res.end(JSON.stringify({ error: "unknown fixture route" }));
  }
});
server.listen(18765, "127.0.0.1", () =>
  console.log("Model QA fixture http://127.0.0.1:18765/v1"),
);
