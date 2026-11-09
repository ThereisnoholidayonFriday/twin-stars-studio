import type { DocumentAsset, Message } from './types';
/** Old name-only references are recoverable only if the name is unambiguous. */
export function messageDocumentIds(message: Message, documents: DocumentAsset[]) {
  if (message.documentIds) return message.documentIds.filter(id => documents.some(doc => doc.id === id));
  return [...new Set((message.attachments || []).flatMap(name => {
    const matches = documents.filter(doc => (doc.relativePath || doc.name) === name);
    return matches.length === 1 ? [matches[0].id] : [];
  }))];
}
