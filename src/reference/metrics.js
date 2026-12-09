/** 个人实验专用。四项数据按组内规范独立计算。 */
export function metrics({ blocks }) {
  let freeTotal = 0;
  let maxFreeBlock = 0;
  let freeBlockCount = 0;
  let usedTotal = 0;
  for (const block of blocks) {
    if (block.state === 'free') {
      freeTotal += block.size;
      maxFreeBlock = Math.max(maxFreeBlock, block.size);
      freeBlockCount++;
    } else {
      usedTotal += block.size;
    }
  }
  return { freeTotal, maxFreeBlock, freeBlockCount, usedTotal };
}
