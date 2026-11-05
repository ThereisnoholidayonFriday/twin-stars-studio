/** Optional NDJSON response; credentials and provider payloads never enter progress frames. */
export function modelProgressStream(input, callModel, parentSignal) {
  const abort = new AbortController();
  const signal = parentSignal
    ? AbortSignal.any([parentSignal, abort.signal])
    : abort.signal;
  const encoder = new TextEncoder();
  let closed = false;
  return new ReadableStream({
    start(controller) {
      const send = (value) => {
        if (!closed)
          controller.enqueue(encoder.encode(JSON.stringify(value) + "\n"));
      };
      Promise.resolve()
        .then(() =>
          callModel(input, undefined, signal, (progress) =>
            send({ type: "progress", progress }),
          ),
        )
        .then((data) => send({ type: "result", data }))
        .catch(() =>
          send({
            type: "result",
            data: {
              ok: false,
              error: signal.aborted ? "请求已停止" : "模型接口处理失败",
              elapsedMs: 0,
              checkedAt: new Date().toISOString(),
            },
          }),
        )
        .finally(() => {
          if (!closed) {
            closed = true;
            controller.close();
          }
        });
    },
    cancel() {
      closed = true;
      abort.abort();
    },
  });
}
