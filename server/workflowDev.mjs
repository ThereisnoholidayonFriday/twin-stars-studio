import { createRequire } from "node:module";
import path from "node:path";
const require = createRequire(import.meta.url);
export default function workflowDev() {
  let service;
  return {
    name: "file-workflow-dev",
    configureServer(server) {
      service =
        require("../desktop/workflow-service.cjs").createWorkflowService({
          profile: path.resolve("build-cache/workflow-dev"),
          credentials: { list: async () => [] },
        });
      server.middlewares.use("/api/workflow", async (req, res) => {
        const address = server.httpServer?.address();
        const port = address && typeof address === "object" ? address.port : null;
        const localOrigins = port
          ? [`http://localhost:${port}`, `http://127.0.0.1:${port}`]
          : [];
        if (
          req.method !== "POST" ||
          req.headers["x-workflow"] !== "local" ||
          (req.headers.origin &&
            !localOrigins.includes(req.headers.origin))
        ) {
          res.writeHead(403);
          res.end();
          return;
        }
        try {
          const chunks = [];
          let size = 0;
          for await (const chunk of req) {
            size += chunk.length;
            if (size > 180 * 1024 * 1024) throw new Error("上传内容过大");
            chunks.push(chunk);
          }
          const { action, input } = JSON.parse(
            Buffer.concat(chunks).toString(),
          );
          const data = await service.call(action, input);
          res.setHeader("Content-Type", "application/json");
          res.end(JSON.stringify({ data }));
        } catch (e) {
          res.setHeader("Content-Type", "application/json");
          res.end(JSON.stringify({ error: e.message }));
        }
      });
      server.httpServer?.on("close", () => void service.close());
    },
    closeBundle() {
      return service?.close();
    },
  };
}
