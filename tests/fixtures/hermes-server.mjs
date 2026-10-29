// Local contract fixture only. Never connects to Hermes, WeChat or any model.
import { createServer } from "node:http";
let enabled = true;
const keys = [
  "WEIXIN_ACCOUNT_ID",
  "WEIXIN_TOKEN",
  "WEIXIN_DM_POLICY",
  "WEIXIN_ALLOWED_USERS",
  "WEIXIN_HOME_CHANNEL",
];
const server = createServer(async (req, res) => {
  res.setHeader("Content-Type", "application/json");
  const send = (data, status = 200) => {
    res.statusCode = status;
    res.end(JSON.stringify(data));
  };
  if (req.url === "/health")
    return send({
      status: "ok",
      platform: "hermes-agent",
      version: "CONTRACT TEST FIXTURE",
    });
  const dashboard = req.url.startsWith("/api/messaging");
  if (
    (dashboard
      ? req.headers["x-hermes-session-token"]
      : req.headers.authorization) !==
    (dashboard ? "fixture-dashboard" : "Bearer fixture-api")
  )
    return send({ error: "fixture unauthorized" }, 401);
  if (req.url === "/health/detailed")
    return send({
      platform: "hermes-agent",
      platforms: { weixin: { state: enabled ? "connected" : "disabled" } },
    });
  if (req.url === "/v1/models")
    return send({ data: [{ id: "fixture-model" }] });
  if (req.url === "/api/messaging/platforms")
    return send({
      platforms: [
        {
          id: "weixin",
          configured: true,
          enabled,
          state: enabled ? "connected" : "disabled",
          env_vars: keys.map((key) => ({ key, is_set: true })),
        },
      ],
    });
  if (req.url === "/api/messaging/platforms/weixin" && req.method === "PUT") {
    const chunks = [];
    for await (const part of req) chunks.push(part);
    const body = JSON.parse(Buffer.concat(chunks).toString("utf8"));
    enabled = body.enabled;
    return send({ ok: true, platform: "weixin" });
  }
  if (req.url === "/api/messaging/platforms/weixin/test")
    return send({
      ok: enabled,
      state: enabled ? "connected" : "disabled",
      message: "Fixture channel diagnostic only",
    });
  send({ error: "fixture not found" }, 404);
});
server.listen(0, "127.0.0.1", () =>
  console.log(
    `Hermes contract fixture only: http://127.0.0.1:${server.address().port}`,
  ),
);
