import { pickBestFit } from '../core/bestFit.js';
import { cloneBlocks, indexOfBlock } from '../core/model.js';
import { pickFirstFit } from './firstFit.js';

const pickers = new Map([['first', pickFirstFit], ['best', pickBestFit]]);

/** 个人实验专用。两种策略共用同一套申请校验、切分和返回值。 */
export function alloc(state, size, id, strategy) {
  const pick = pickers.get(strategy);
  if (!pick) throw new Error(`未知策略 ${strategy}`);
  if (!Number.isInteger(size) || size <= 0 || size > state.size) {
    return { ok: false, reason: 'bad_size', state };
  }
  if (!Number.isInteger(id) || id <= 0 || indexOfBlock(state.blocks, id) !== -1) {
    return { ok: false, reason: 'duplicate_id', state };
  }

  const index = pick(state.blocks, size);
  if (index === -1) return { ok: false, reason: 'no_fit', state };

  const blocks = cloneBlocks(state.blocks);
  const { start, size: freeSize } = blocks[index];
  const used = { id, start, size, state: 'used' };
  blocks[index] = used;
  if (size < freeSize) {
    blocks.splice(index + 1, 0, { id: null, start: start + size, size: freeSize - size, state: 'free' });
  }
  return { ok: true, state: { ...state, blocks }, blockId: id };
}
