// Disk representation only: callers still receive original strings and objects.
const TAG = '__twin_stars_storage__';
export const LARGE_VALUE_LENGTH = 32 * 1024;
export type WorkspaceRecord = { storageFormat: 2; state: unknown };
export function isWorkspaceRecord(value: unknown): value is WorkspaceRecord {
  return !!value && typeof value === 'object' && 'storageFormat' in value;
}
function plain(value: object) {
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}
function assign(target: object, key: string, value: unknown) {
  Object.defineProperty(target, key, { value, writable: true, enumerable: true, configurable: true });
}
export function workspaceValueIds(record: WorkspaceRecord): Set<string> {
  if (record.storageFormat !== 2) throw new Error('不支持的本地存储版本，请使用更新后的客户端。');
  const ids = new Set<string>(), seen = new WeakSet<object>(), queue = [record.state];
  while (queue.length) {
    const item = queue.pop();
    if (!item || typeof item !== 'object' || seen.has(item)) continue;
    seen.add(item);
    const value = item as Record<string, unknown>;
    if (!Array.isArray(item) && value[TAG] === 'value') {
      if (typeof value.id !== 'string') throw new Error('本地资料引用损坏。');
      ids.add(value.id);
    } else if (!Array.isArray(item) && value[TAG] === 'literal') {
      queue.push(...Object.values(value.entries as object));
    } else if (Array.isArray(item) || plain(item)) queue.push(...Object.values(item));
  }
  return ids;
}
export function createWorkspaceCodec() {
  let strings = new Map<string, string>();
  return {
    async prepare(state: unknown) {
      // Sharing/cycles are preserved within a snapshot. Callers may mutate loaded
      // objects, so never reuse an encoded object across separate saves.
      const encoded = new WeakMap<object, unknown>();
      const pending = new Map<string, string>(), freshStrings = new Map<string, string>();
      let deadline = performance.now() + 8, visited = 0;
      const encode = async (value: unknown): Promise<unknown> => {
        if (++visited % 32 === 0 && performance.now() >= deadline) {
          await new Promise(resolve => setTimeout(resolve, 0));
          deadline = performance.now() + 8;
        }
        if (typeof value === 'string' && value.length >= LARGE_VALUE_LENGTH) {
          let id = strings.get(value) || freshStrings.get(value);
          if (!id) { id = crypto.randomUUID(); freshStrings.set(value, id); pending.set(id, value); }
          return { [TAG]: 'value', id };
        }
        if (!value || typeof value !== 'object' || (!Array.isArray(value) && !plain(value))) return value;
        if (encoded.has(value)) return encoded.get(value);
        const target: Record<string, unknown> | unknown[] = Array.isArray(value) ? new Array(value.length) : {};
        const result = !Array.isArray(value) && Object.hasOwn(value, TAG) ? { [TAG]: 'literal', entries: target } : target;
        encoded.set(value, result);
        for (const [key, child] of Object.entries(value)) assign(target, key, await encode(child));
        return result;
      };
      try {
        const record: WorkspaceRecord = { storageFormat: 2, state: await encode(state) };
        const ids = workspaceValueIds(record);
        const values = new Map<string, string>();
        for (const [value, id] of strings) if (ids.has(id)) values.set(id, value);
        for (const [value, id] of freshStrings) if (ids.has(id)) values.set(id, value);
        return {
          record, pending, values,
          commit() {
            const next = new Map<string, string>();
            for (const [value, id] of strings) if (ids.has(id)) next.set(value, id);
            for (const [value, id] of freshStrings) if (ids.has(id)) next.set(value, id);
            strings = next;
          },
          abort() { /* Only commit publishes the new string IDs. */ },
        };
      } catch (error) { throw error; }
    },
    restore(record: WorkspaceRecord, values: Map<string, string>): unknown {
      workspaceValueIds(record);
      const decoded = new WeakMap<object, unknown>();
      const decode = (item: unknown): unknown => {
        if (!item || typeof item !== 'object' || (!Array.isArray(item) && !plain(item))) return item;
        if (decoded.has(item)) return decoded.get(item);
        const value = item as Record<string, unknown>;
        if (!Array.isArray(item) && value[TAG] === 'value') {
          const text = values.get(value.id as string);
          if (typeof text !== 'string') throw new Error('本地图片或资料记录缺失，已停止加载以保护原项目。');
          strings.set(text, value.id as string);
          return text;
        }
        const literal = !Array.isArray(item) && value[TAG] === 'literal';
        const target = Array.isArray(item) ? new Array(item.length) : {};
        decoded.set(item, target);
        for (const [key, child] of Object.entries(literal ? value.entries as object : item)) assign(target, key, decode(child));
        return target;
      };
      return decode(record.state);
    },
  };
}
