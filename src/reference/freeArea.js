import { cloneBlocks, indexOfBlock } from '../core/model.js';

/** 个人实验专用。单次释放至多与左右两个相邻空闲块合并。 */
export function free(state, id) {
  const index = indexOfBlock(state.blocks, id);
  if (index === -1) return { ok: false, reason: 'bad_id', state };

  const blocks = cloneBlocks(state.blocks);
  const first = blocks[index - 1]?.state === 'free' ? index - 1 : index;
  const last = blocks[index + 1]?.state === 'free' ? index + 1 : index;
  const start = blocks[first].start;
  const end = blocks[last].start + blocks[last].size;
  blocks.splice(first, last - first + 1, { id: null, start, size: end - start, state: 'free' });
  return { ok: true, state: { ...state, blocks } };
}
