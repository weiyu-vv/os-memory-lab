/**
 * 最佳适应
 * 负责人：成员二　规范：docs/spec.md 第 4 节
 *
 * 规则：所有 size >= request 的空闲块中取最小者；同大小取 start 最小者（低地址）。
 * 注意：这里的"最佳"只针对这一次申请，不代表整体效果最好——报告里要说明这一点。
 */

/**
 * @param {import('./model.js').Block[]} blocks
 * @param {number} request
 * @returns {number} 选中块的下标，没有合适块返回 -1
 */
export function pickBestFit(blocks, request) {
  if (!Number.isInteger(request) || request <= 0) return -1;

  let bestIndex = -1;
  for (let i = 0; i < blocks.length; i++) {
    const candidate = blocks[i];
    if (candidate.state !== 'free' || candidate.size < request) continue;

    const best = blocks[bestIndex];
    if (
      bestIndex === -1 || candidate.size < best.size ||
      (candidate.size === best.size && candidate.start < best.start)
    ) {
      bestIndex = i;
    }
  }
  return bestIndex;
}
