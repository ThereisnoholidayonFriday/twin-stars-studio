// Local QA contract fixture. No real model, credentials, or paid calls.
import { createServer } from "node:http";
const png =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a3ioAAAAASUVORK5CYII=";
const server = createServer(async (req, res) => {
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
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
              content:
                "本机 QA 测试服务已收到请求。这是测试响应，不是真实模型生成。",
            },
          },
        ],
        usage: { completion_tokens: 24 },
      }),
    );
  else if (req.url === "/v1/images/generations")
    res.end(JSON.stringify({ data: [{ b64_json: png }] }));
  else {
    res.writeHead(404);
    res.end(JSON.stringify({ error: "unknown fixture route" }));
  }
});
server.listen(18765, "127.0.0.1", () =>
  console.log("Model QA fixture http://127.0.0.1:18765/v1"),
);
