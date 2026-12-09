/**
 * 首次适应
 * 负责人：成员一（规则）/ 成员二（与最佳适应的对照）
 * 规范：docs/spec.md 第 4 节
 */

/**
 * 按 start 递增扫描，返回第一个 size >= request 的空闲块下标，没有返回 -1。
 * @param {import('./model.js').Block[]} blocks
 * @param {number} request
 * @returns {number}
 */
export function pickFirstFit(blocks, request) {
  for (let i = 0; i < blocks.length; i += 1) {
    const b = blocks[i];
    if (b.state === 'free' && b.size >= request) return i;
  }
  return -1;
}
