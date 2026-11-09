import { it, expect } from 'vitest';
import { unused } from '../scripts/prune-office-runtime.cjs';
it('prunes only headless-unused resources while preserving document rendering dependencies', () => {
  for (const file of ['share/extensions/dict-en/en_US.dic', 'share/extensions/dict-en/en_US.aff', 'share/extensions/dict-en/th_en_US.dat', 'help/en-US/help.db', 'share/config/images_breeze.zip']) expect(unused(file), file).toBe(true);
  for (const file of ['share/extensions/dict-en/hyph_en_US.dic', 'share/extensions/dict-en/dictionaries.xcu', 'Fonts/arial.ttf', 'share/config/images_colibre.zip', 'program/swlo.dll', 'share/registry/main.xcd', 'LICENSE.html']) expect(unused(file), file).toBe(false);
});
