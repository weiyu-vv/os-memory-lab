/**
 * 申请：校验 → 选块 → 切分
 * 负责人：成员一　规范：docs/spec.md 第 3.1、4、5 节
 */
import { pickFirstFit } from './firstFit.js';
import { pickBestFit } from './bestFit.js';

/** 策略标识，UI 与测试都用这里的常量，不要写字面量 */
export const STRATEGIES = ['first', 'best'];

/**
 * 按策略选候选空闲块下标，无候选返回 -1
 * @param {import('./model.js').Block[]} blocks
 * @param {number} request
 * @param {'first'|'best'} strategy
 */
export function pickCandidate(blocks, request, strategy = 'first') {
  if (strategy === 'first') return pickFirstFit(blocks, request);
  if (strategy === 'best') return pickBestFit(blocks, request);
  throw new Error(`pickCandidate: 未知策略 ${strategy}`);
}

/**
 * @param {import('./model.js').MemState} state
 * @param {number} size
 * @param {number} id
 * @param {'first'|'best'} strategy
 * @returns {{ ok: boolean, state: import('./model.js').MemState, blockId?: number, reason?: string, detail?: string }}
 */
export function alloc(state, size, id, strategy = 'first') {
  // 1 校验：size → id → 选块（顺序决定 reason，见 spec 第 3.1 节）
  if (!Number.isInteger(size) || size <= 0) {
    return { ok: false, state, reason: 'bad_size', detail: `size 必须是正整数，收到 ${size}` };
  }
  if (size > state.size) {
    return { ok: false, state, reason: 'bad_size', detail: `申请 ${size} 超过总容量 ${state.size}` };
  }
  if (!Number.isInteger(id) || id <= 0) {
    return { ok: false, state, reason: 'bad_id', detail: `id 必须是正整数，收到 ${id}` };
  }
  if (state.blocks.some((b) => b.state === 'used' && b.id === id)) {
    return { ok: false, state, reason: 'duplicate_id', detail: `id ${id} 已被占用` };
  }

  // 2 选块
  const idx = pickCandidate(state.blocks, size, strategy);
  if (idx < 0) {
    const free = state.blocks.filter((b) => b.state === 'free');
    const freeTotal = free.reduce((acc, b) => acc + b.size, 0);
    const maxFreeBlock = free.reduce((max, b) => Math.max(max, b.size), 0);
    return {
      ok: false,
      state,
      reason: 'no_fit',
      detail: `没有 ${size} 的空闲块：空闲总量 ${freeTotal}，最大空闲块 ${maxFreeBlock}`,
    };
  }

  // 3 切分：低地址转 used，高地址剩余保持 free
  const target = state.blocks[idx];
  const blocks = state.blocks.slice(0, idx);
  if (target.size === size) {
    blocks.push({ ...target, id, state: 'used' });
  } else {
    blocks.push({ id, start: target.start, size, state: 'used' });
    blocks.push({ id: null, start: target.start + size, size: target.size - size, state: 'free' });
  }
  blocks.push(...state.blocks.slice(idx + 1));

  return { ok: true, state: { size: state.size, blocks }, blockId: id };
}
