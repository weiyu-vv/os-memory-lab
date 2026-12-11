/**
 * 指标
 * 负责人：成员三 张雨轩　规范：docs/spec.md 第 7 节
 *
 * 四个指标分开报告，禁止合成"利用率"之类的单一数字——
 * 把 freeTotal、maxFreeBlock、best 混成一个指标，正是本题要求识别的错误。
 *
 * usedTotal 按 spec 第 7 节定义为 size - freeTotal：在不变量 I2 成立时，
 * 它等于所有 used 块 size 之和；I2 被破坏时以本定义为准，便于暴露差异。
 */

/**
 * @param {import('./model.js').MemState} state
 * @returns {{ freeTotal: number, maxFreeBlock: number, freeBlockCount: number, usedTotal: number }}
 */
export function metrics(state) {
  const blocks = Array.isArray(state?.blocks) ? state.blocks : [];

  let freeTotal = 0;
  let maxFreeBlock = 0;
  let freeBlockCount = 0;

  for (const block of blocks) {
    if (block?.state !== 'free') continue;
    freeTotal += block.size;
    if (block.size > maxFreeBlock) maxFreeBlock = block.size;
    freeBlockCount += 1;
  }

  // 没有空闲块时 maxFreeBlock 取 0（不是 -Infinity / NaN）：0 才能参与"申请 size 是否可行"的比较
  return { freeTotal, maxFreeBlock, freeBlockCount, usedTotal: state.size - freeTotal };
}
