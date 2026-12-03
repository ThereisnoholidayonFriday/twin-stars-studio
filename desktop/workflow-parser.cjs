const { parentPort, workerData } = require("node:worker_threads");
require("./local-materials.cjs")
  .parseMaterial(Buffer.from(workerData.bytes), workerData.name, {
    fullText: true,
    renderOffice: false,
    ocrEnabled: false,
    readImages: false,
  })
  .then(
    (data) => parentPort.postMessage({ data }),
    (error) => parentPort.postMessage({ error: error.message }),
  );
