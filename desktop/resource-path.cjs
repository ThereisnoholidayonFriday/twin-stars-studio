const path = require('node:path');
const fs = require('node:fs');
module.exports = () => process.resourcesPath && fs.existsSync(path.join(process.resourcesPath, 'studio-resources'))
  ? path.join(process.resourcesPath, 'studio-resources') : path.resolve(__dirname, '../resources');
