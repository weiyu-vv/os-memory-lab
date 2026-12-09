export { createState } from '../core/model.js';

/** 个人实验专用。检查完整覆盖、守恒、空闲块合并和编号唯一性。 */
export function checkInvariants({ size, blocks }) {
  const violations = [];
  const ids = new Set();
  let nextStart = 0;
  let total = 0;
  let classifiedTotal = 0;
  let previousWasFree = false;

  for (const block of blocks) {
    const { start, size: length, state, id } = block;
    const isFree = state === 'free';
    const isUsed = state === 'used';
    if (!Number.isInteger(start) || start !== nextStart || !Number.isInteger(length) || length <= 0 ||
        start + length > size || (!isFree && !isUsed)) {
      violations.push({ rule: 'I1', at: start, detail: '分区非法、重叠、有缝隙或超出容量' });
    }
    if (isFree && previousWasFree) {
      violations.push({ rule: 'I3', at: start, detail: '相邻空闲区尚未合并' });
    }
    if ((isFree && id !== null) || (isUsed && (!Number.isInteger(id) || id <= 0 || ids.has(id)))) {
      violations.push({ rule: 'I4', at: start, detail: '空闲块编号应为 null，已分配块应使用唯一正整数编号' });
    }
    if (isUsed) ids.add(id);

    total += length;
    if (isFree || isUsed) classifiedTotal += length;
    nextStart = start + length;
    previousWasFree = isFree;
  }

  if (!Number.isInteger(size) || size <= 0 || nextStart !== size) {
    violations.push({ rule: 'I1', at: nextStart, detail: '分区必须连续覆盖完整内存' });
  }
  if (total !== size || classifiedTotal !== size) {
    violations.push({ rule: 'I2', at: nextStart, detail: '分区总量或已分配量与空闲量之和不等于总容量' });
  }
  return { ok: violations.length === 0, violations };
}
