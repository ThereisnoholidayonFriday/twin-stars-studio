import { beforeEach, afterEach } from 'vitest';
import { createRequire } from 'node:module';
const { configureOcr, createGlmOcr, CACHE_VERSION } = createRequire(import.meta.url)('../desktop/glm-ocr.cjs');
// Synthetic workflow/product fixtures contain no lettering. Exercise the
// default OCR stage offline, alongside their existing mocked vision models.
beforeEach(() => configureOcr(async () => ({ text: '', engine: 'glm-ocr', cacheVersion: CACHE_VERSION })));
afterEach(() => configureOcr(createGlmOcr()));
