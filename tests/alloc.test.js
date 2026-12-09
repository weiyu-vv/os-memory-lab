/**
 * 首次适应与申请流程测试（负责人：成员一 田小川）
 * 规范：docs/spec.md 第 3.1、4、5 节
 *
 * 覆盖 strategy='first' 与 'best'：两者共用校验与切分，只有选块规则不同。
 * 每个用例都断言失败不改变状态——这是题面硬要求，也是本题的核心约束。
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { createState, checkInvariants } from '../src/core/model.js';
import { alloc } from '../src/core/allocator.js';

const st = (size, blocks) => ({ size, blocks });
const used = (id, start, size) => ({ id, start, size, state: 'used' });
const free = (start, size) => ({ id: null, start, size, state: 'free' });

test('正常切分：低地址转 used，高地址剩余保持 free', () => {
  const r = alloc(createState(64), 8, 1, 'first');
  assert.equal(r.ok, true);
  assert.equal(r.blockId, 1);
  assert.deepEqual(r.state.blocks, [used(1, 0, 8), free(8, 56)]);
  assert.equal(checkInvariants(r.state).ok, true);
});

test('正好占满：不产生长度为 0 的空闲块', () => {
  const r = alloc(createState(64), 64, 1, 'first');
  assert.equal(r.ok, true);
  assert.deepEqual(r.state.blocks, [used(1, 0, 64)]);
  assert.equal(checkInvariants(r.state).ok, true);
});

test('首次适应选第一个够大的块（低地址优先）', () => {
  const s = st(64, [free(0, 10), used(1, 10, 20), free(30, 34)]);
  const r = alloc(s, 8, 2, 'first');
  assert.equal(r.ok, true);
  assert.deepEqual(r.state.blocks, [used(2, 0, 8), free(8, 2), used(1, 10, 20), free(30, 34)]);
  assert.equal(checkInvariants(r.state).ok, true);
});

test('首次适应跳过不够大的块，不回头', () => {
  const s = st(64, [free(0, 4), used(1, 4, 10), free(14, 50)]);
  const r = alloc(s, 8, 2, 'first');
  assert.equal(r.ok, true);
  assert.deepEqual(r.state.blocks, [free(0, 4), used(1, 4, 10), used(2, 14, 8), free(22, 42)]);
});

test('no_fit：空闲总量够但最大空闲块不够', () => {
  const s = st(64, [free(0, 10), used(1, 10, 20), free(30, 10), used(2, 40, 24)]);
  const r = alloc(s, 16, 3, 'first');
  assert.equal(r.ok, false);
  assert.equal(r.reason, 'no_fit');
  assert.match(r.detail, /空闲总量 20/);
  assert.match(r.detail, /最大空闲块 10/);
  assert.deepEqual(r.state, s, '失败必须不改变状态');
});

test('bad_size：size 为 0、负数、非整数', () => {
  for (const bad of [0, -8, 1.5]) {
    const r = alloc(createState(64), bad, 1, 'first');
    assert.equal(r.ok, false);
    assert.equal(r.reason, 'bad_size');
  }
});

test('bad_size：申请量超过总容量', () => {
  const r = alloc(createState(64), 100, 1, 'first');
  assert.equal(r.ok, false);
  assert.equal(r.reason, 'bad_size');
  assert.match(r.detail, /超过总容量/);
});

test('duplicate_id：id 已被占用', () => {
  const first = alloc(createState(64), 8, 1, 'first');
  const r = alloc(first.state, 8, 1, 'first');
  assert.equal(r.ok, false);
  assert.equal(r.reason, 'duplicate_id');
  assert.deepEqual(r.state, first.state, '失败必须不改变状态');
});

test('bad_id：id 不是正整数', () => {
  for (const bad of [0, -1, 2.5, 'x']) {
    const r = alloc(createState(64), 8, bad, 'first');
    assert.equal(r.ok, false);
    assert.equal(r.reason, 'bad_id');
  }
});

test('纯函数：不修改入参', () => {
  const s = createState(64);
  const snapshot = JSON.parse(JSON.stringify(s));
  const r = alloc(s, 8, 1, 'first');
  assert.equal(r.ok, true);
  assert.deepEqual(s, snapshot, 'alloc 不能改动传入的 state');
  assert.notEqual(r.state, s, '成功时必须返回新对象');
});

test('连续 5 次申请后不变量始终成立', () => {
  let s = createState(100);
  const sizes = [20, 10, 30, 5, 15];
  for (let i = 0; i < sizes.length; i += 1) {
    const r = alloc(s, sizes[i], i + 1, 'first');
    assert.equal(r.ok, true, `第 ${i + 1} 次申请失败：${r.reason}`);
    s = r.state;
    const inv = checkInvariants(s);
    assert.equal(inv.ok, true, `第 ${i + 1} 步后不变量被破坏：${JSON.stringify(inv.violations)}`);
  }
});

test('最佳适应：两块空闲都够时选更小的那块，不用低地址的大块', () => {
  const s = {
    size: 64,
    blocks: [
      { id: 1, start: 0, size: 10, state: 'used' },
      { id: null, start: 10, size: 30, state: 'free' },
      { id: 2, start: 40, size: 8, state: 'used' },
      { id: null, start: 48, size: 16, state: 'free' },
    ],
  };
  const r = alloc(s, 12, 3, 'best');
  assert.equal(r.ok, true);
  // 30 与 16 都够 12；最佳适应必须用 16 那块（地址 48），从低地址切出 12+4
  assert.deepEqual(r.state.blocks, [
    { id: 1, start: 0, size: 10, state: 'used' },
    { id: null, start: 10, size: 30, state: 'free' },
    { id: 2, start: 40, size: 8, state: 'used' },
    { id: 3, start: 48, size: 12, state: 'used' },
    { id: null, start: 60, size: 4, state: 'free' },
  ]);
  assert.equal(checkInvariants(r.state).ok, true);
});

test('同一状态下首次适应与最佳适应选不同的块', () => {
  const s = {
    size: 64,
    blocks: [
      { id: 1, start: 0, size: 10, state: 'used' },
      { id: null, start: 10, size: 30, state: 'free' },
      { id: 2, start: 40, size: 8, state: 'used' },
      { id: null, start: 48, size: 16, state: 'free' },
    ],
  };
  const first = alloc(s, 12, 3, 'first');
  const best = alloc(s, 12, 3, 'best');
  // 首次适应取低地址的 30 块 → 新块起点 10；最佳适应取 16 块 → 起点 48
  assert.equal(first.state.blocks[1].start, 10);
  assert.equal(first.state.blocks[1].id, 3);
  assert.equal(best.state.blocks[3].start, 48);
  assert.equal(best.state.blocks[3].id, 3);
  assert.equal(first.state.blocks.length, 5);
  assert.equal(best.state.blocks.length, 5);
  // 两者剩余最大空闲块不同：首次适应留 18，最佳适应留 30
  assert.equal(Math.max(...first.state.blocks.filter(b => b.state === 'free').map(b => b.size)), 18);
  assert.equal(Math.max(...best.state.blocks.filter(b => b.state === 'free').map(b => b.size)), 30);
});
