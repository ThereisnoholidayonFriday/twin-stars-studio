import { initialize } from './bridge.js';
window.EXCALIDRAW_ASSET_PATH = '/inspiration/excalidraw/';
initialize().then(() => import('./main.jsx')).catch((error) => {
  const message = document.createElement('p');
  message.textContent = `灵感画布无法打开：${error.message}`;
  message.setAttribute('role', 'alert');
  document.getElementById('root').append(message);
});
