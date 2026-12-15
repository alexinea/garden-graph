/**
 * FNV-1a 字符串散列，用于结构签名（判断图谱结构是否变化、可否复用坐标）。
 * 与《世界拼图》`Core.fnv1a()` 同款算法，保证迁移后签名一致。
 */
export function fnv1a(input: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, "0");
}