import { expect, it } from 'vitest';
import { sourceParseRecovery } from '../desktop/source-parse-recovery.cjs';
import { runFailure } from '../desktop/run-failure.cjs';
import { hash } from '../desktop/service-storage.cjs';

it('recognizes the actual blocked Office snapshot without decoding or rewriting evidence', () => {
  const saved = { relativePath: '图需文档\\HY21BDC图需 (1).xlsx', fileSha256: 'efab7933d486a9a99eede15bc54b1bc80e3f3a1d06449def78044bc112cd7d46', version: '9e759f46f4555369e50412b20641656440f8d75259161ef101c665229300e47b', text: '双重锁定倾斜系统&#10;将伞面稳固锁定在您选择的角度' };
  const before = JSON.stringify(saved);
  expect(runFailure(sourceParseRecovery([saved]))).toMatchObject({ code: 'SOURCE_PARSE_OUTDATED', kind: 'validation', recovery: 'refresh-inputs' });
  expect(JSON.stringify(saved)).toBe(before);
  expect(sourceParseRecovery([{ ...saved, version: hash([saved.relativePath, saved.fileSha256, 'studio-materials-3-office-xml-text-1']) }])).toBeNull();
});

it('does not mistake literal entities, ordinary text, missing identities or unknown versions for the old Office parser', () => {
  for (const relativePath of ['reference.txt', 'notes.md', 'product.png']) {
    const fileSha256 = 'test';
    expect(sourceParseRecovery([{ relativePath, fileSha256, version: hash([relativePath, fileSha256, 'studio-materials-3']), text: '&#10;' }])).toBeNull();
  }
  expect(sourceParseRecovery([{ relativePath: 'literal.xlsx', text: '&#10;' }, { relativePath: 'new.xlsx', fileSha256: 'test', version: 'unknown' }])).toBeNull();
});
