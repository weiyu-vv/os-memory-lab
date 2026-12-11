/**
 * 指标测试（负责人：成员三 张雨轩）
 * 规范：docs/spec.md 第 7 节
 *
 * 四个指标分开报告，任何一个合成"利用率/碎片率"都算错。
 * 边界：没有空闲块时 maxFreeBlock 必须是 0，不是 -Infinity 也不是 NaN。
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { createState, checkInvariants } from '../src/core/model.js';
import { alloc } from '../src/core/allocator.js';
import { free } from '../src/core/freeArea.js';
import { metrics } from '../src/core/metrics.js';

const st = (size, blocks) => ({ size, blocks });
const used = (id, start, size) => ({ id, start, size, state: 'used' });
const noId = (start, size) => ({ id: null, start, size, state: 'free' });

test('初始状态：整块空闲', () => {
  assert.deepEqual(metrics(createState(64)), {
    freeTotal: 64,
    maxFreeBlock: 64,
    freeBlockCount: 1,
    usedTotal: 0,
  });
});

test('全部分配完：没有空闲块时 maxFreeBlock 取 0', () => {
  const r = alloc(createState(64), 64, 1, 'first');
  assert.deepEqual(metrics(r.state), { freeTotal: 0, maxFreeBlock: 0, freeBlockCount: 0, usedTotal: 64 });
});

test('切分一次：空闲总量与最大空闲块同时变成 56', () => {
  const r = alloc(createState(64), 8, 1, 'first');
  assert.deepEqual(metrics(r.state), {
    freeTotal: 56,
    maxFreeBlock: 56,
    freeBlockCount: 1,
    usedTotal: 8,
  });
});

test('多块混合布局：四项分别对上', () => {
  const s = st(100, [used(1, 0, 10), noId(10, 30), used(2, 40, 10), noId(50, 50)]);
  assert.deepEqual(metrics(s), {
    freeTotal: 80,
    maxFreeBlock: 50,
    freeBlockCount: 2,
    usedTotal: 20,
  });
});

test('maxFreeBlock 取最大值，不是最后一块的大小', () => {
  const s = st(100, [used(1, 0, 10), noId(10, 50), used(2, 60, 10), noId(70, 30)]);
  const m = metrics(s);
  assert.equal(m.maxFreeBlock, 50);
  assert.equal(m.freeBlockCount, 2);
});

test('只返回四项，不合成利用率或碎片率', () => {
  const m = metrics(createState(64));
  assert.deepEqual(Object.keys(m).sort(), ['freeBlockCount', 'freeTotal', 'maxFreeBlock', 'usedTotal']);
  for (const bad of ['utilization', 'fragmentation', 'fragRate', 'efficiency', 'score']) {
    assert.equal(bad in m, false, `指标里不应出现 ${bad}`);
  }
});

test('守恒：freeTotal + usedTotal 恒等于总容量', () => {
  let state = createState(96);
  state = alloc(state, 12, 1, 'first').state;
  state = alloc(state, 30, 2, 'best').state;
  state = alloc(state, 6, 3, 'first').state;
  state = free(state, 2).state;
  state = alloc(state, 8, 4, 'best').state;
  state = free(state, 1).state;

  const m = metrics(state);
  assert.equal(m.freeTotal + m.usedTotal, state.size);
  const usedSum = state.blocks.filter((b) => b.state === 'used').reduce((acc, b) => acc + b.size, 0);
  assert.equal(m.usedTotal, usedSum, '合法状态下 usedTotal 应等于 used 块长度之和');
  assert.equal(checkInvariants(state).ok, true);
});

test('指标不修改入参', () => {
  const s = st(64, [used(1, 0, 8), noId(8, 56)]);
  s.blocks.forEach((b) => Object.freeze(b));
  Object.freeze(s.blocks);
  Object.freeze(s);

  const m = metrics(s);
  assert.deepEqual(s, st(64, [used(1, 0, 8), noId(8, 56)]));
  assert.equal(m.freeTotal, 56);
});

test('随释放合并变化：空闲块数 2 → 1，最大块回到整块', () => {
  let state = createState(60);
  for (const id of [1, 2, 3]) state = alloc(state, 20, id, 'first').state;
  assert.deepEqual(metrics(state), { freeTotal: 0, maxFreeBlock: 0, freeBlockCount: 0, usedTotal: 60 });

  state = free(state, 2).state;
  assert.deepEqual(metrics(state), { freeTotal: 20, maxFreeBlock: 20, freeBlockCount: 1, usedTotal: 40 });

  state = free(state, 1).state; // 仅左合并：[0,40)
  assert.deepEqual(metrics(state), { freeTotal: 40, maxFreeBlock: 40, freeBlockCount: 1, usedTotal: 20 });

  state = free(state, 3).state; // 仅左合并：[0,60)
  assert.deepEqual(metrics(state), { freeTotal: 60, maxFreeBlock: 60, freeBlockCount: 1, usedTotal: 0 });
});

test('手算大布局：128 字节、两块空闲', () => {
  const s = st(128, [used(1, 0, 32), noId(32, 16), used(2, 48, 16), noId(64, 64)]);
  assert.deepEqual(metrics(s), {
    freeTotal: 80,
    maxFreeBlock: 64,
    freeBlockCount: 2,
    usedTotal: 48,
  });
});
