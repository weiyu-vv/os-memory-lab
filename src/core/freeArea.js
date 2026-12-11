/**
 * 释放与相邻合并
 * 负责人：成员三 张雨轩　规范：docs/spec.md 第 3.2、5 节
 *
 * 校验：id 不存在 / 已经释放 / 从未分配，统一归 bad_id（spec 第 10 节），
 * 失败时原状态深相等返回，一个字段都不动。
 * 合并：目标块先转成 free，再看左邻、再看右邻；合并后继续看，
 * 直到两侧都不是 free。因为 I3 保证空闲块两两不相邻，正常状态下
 * 一次释放最多触发两次合并。
 */
import { cloneBlocks, indexOfBlock } from './model.js';

/**
 * @param {import('./model.js').MemState} state
 * @param {number} id
 * @returns {{ ok: boolean, state: import('./model.js').MemState, reason?: string, detail?: string }}
 */
export function free(state, id) {
  // 1 校验：只有 used 块能释放；非整数 id 直接当 bad_id，不必进查找
  let index = Number.isInteger(id) ? indexOfBlock(state.blocks, id) : -1;
  if (index === -1) {
    return {
      ok: false,
      state,
      reason: 'bad_id',
      detail: Number.isInteger(id)
        ? `id ${id} 不在已分配表中：从未申请，或已经释放过`
        : `free 的 id 必须是正整数，收到 ${id}`,
    };
  }

  // 2 深拷贝后原地合并，入参不参与任何写操作
  const blocks = cloneBlocks(state.blocks);
  blocks[index] = { id: null, start: blocks[index].start, size: blocks[index].size, state: 'free' };

  // 3 向左合并：左邻空闲就并进来，合并后的块落在 index-1，继续看它的左邻
  while (index > 0 && blocks[index - 1].state === 'free') {
    const left = blocks[index - 1];
    const merged = {
      id: null,
      start: left.start,
      size: left.size + blocks[index].size,
      state: 'free',
    };
    blocks.splice(index - 1, 2, merged);
    index -= 1;
  }

  // 4 向右合并：右邻空闲就并进来，合并块仍在 index，继续看新的右邻
  while (index < blocks.length - 1 && blocks[index + 1].state === 'free') {
    const merged = {
      id: null,
      start: blocks[index].start,
      size: blocks[index].size + blocks[index + 1].size,
      state: 'free',
    };
    blocks.splice(index, 2, merged);
  }

  return { ok: true, state: { size: state.size, blocks } };
}
