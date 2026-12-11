/**
 * 释放与合并测试（负责人：成员三 张雨轩）
 * 规范：docs/spec.md 第 3.2、5、6 节
 *
 * 覆盖三种合并（仅左、仅右、两侧）、首末块、链式释放、重复释放、非法 id，
 * 以及"失败不改状态"和"纯函数"两条硬约束。每个成功用例都过一遍 checkInvariants。
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { createState, checkInvariants } from '../src/core/model.js';
import { alloc } from '../src/core/allocator.js';
import { free } from '../src/core/freeArea.js';

const st = (size, blocks) => ({ size, blocks });
const used = (id, start, size) => ({ id, start, size, state: 'used' });
const noId = (start, size) => ({ id: null, start, size, state: 'free' });

/** 冻结状态，任何对入参的写入都会在严格模式下抛错 */
function deepFreeze(state) {
  state.blocks.forEach((block) => Object.freeze(block));
  Object.freeze(state.blocks);
  return Object.freeze(state);
}

const layout = (state) => state.blocks.map((b) => `[${b.start},${b.start + b.size}) ${b.state}`);

test('没有空闲邻块：只把目标块转成 free，块数 +1', () => {
  const s = st(64, [used(1, 0, 24), used(2, 24, 16), used(3, 40, 24)]);
  const r = free(s, 2);
  assert.equal(r.ok, true);
  assert.deepEqual(r.state.blocks, [used(1, 0, 24), noId(24, 16), used(3, 40, 24)]);
  assert.equal(checkInvariants(r.state).ok, true, JSON.stringify(checkInvariants(r.state).violations));
});

test('仅左邻空闲：向左合并，一个释放只动两块', () => {
  const s = st(60, [noId(0, 20), used(1, 20, 20), used(2, 40, 20)]);
  const r = free(s, 1);
  assert.equal(r.ok, true);
  assert.deepEqual(r.state.blocks, [noId(0, 40), used(2, 40, 20)]);
  assert.equal(checkInvariants(r.state).ok, true);
});

test('仅右邻空闲：向右合并，起点仍是释放块自己的起点', () => {
  const s = st(60, [used(1, 0, 20), used(2, 20, 20), noId(40, 20)]);
  const r = free(s, 2);
  assert.equal(r.ok, true);
  assert.deepEqual(r.state.blocks, [used(1, 0, 20), noId(20, 40)]);
  assert.equal(checkInvariants(r.state).ok, true);
});

test('两侧都空闲：三块并成一块', () => {
  const s = st(60, [noId(0, 20), used(1, 20, 20), noId(40, 20)]);
  const r = free(s, 1);
  assert.equal(r.ok, true);
  assert.deepEqual(r.state.blocks, [noId(0, 60)]);
  assert.equal(checkInvariants(r.state).ok, true);
});

test('释放首块并向右合并：起点保持 0', () => {
  const s = st(64, [used(1, 0, 8), noId(8, 16), used(2, 24, 40)]);
  const r = free(s, 1);
  assert.deepEqual(r.state.blocks, [noId(0, 24), used(2, 24, 40)]);
  assert.equal(r.state.blocks[0].start, 0);
});

test('释放末块并向左合并：终点等于总容量', () => {
  const s = st(64, [used(1, 0, 8), used(2, 8, 8), noId(16, 48)]);
  const r = free(s, 2);
  const last = r.state.blocks.at(-1);
  assert.deepEqual(r.state.blocks, [used(1, 0, 8), noId(8, 56)]);
  assert.equal(last.start + last.size, 64);
});

test('释放唯一的已分配块：内存恢复成初始的整块空闲', () => {
  const allocated = alloc(createState(64), 64, 1, 'first');
  const r = free(allocated.state, 1);
  assert.equal(r.ok, true);
  assert.deepEqual(r.state.blocks, [noId(0, 64)]);
  assert.deepEqual(r.state, createState(64), '释放干净后应当与初始状态完全一致');
});

test('链式释放：三块相邻依次释放，最后并成一块且每步不变量成立', () => {
  let state = createState(60);
  for (const id of [1, 2, 3]) state = alloc(state, 20, id, 'first').state;

  for (const id of [1, 2, 3]) {
    const r = free(state, id);
    assert.equal(r.ok, true);
    state = r.state;
    const inv = checkInvariants(state);
    assert.equal(inv.ok, true, `释放 #${id} 后不变量被破坏：${JSON.stringify(inv.violations)}`);
  }
  assert.deepEqual(state.blocks, [noId(0, 60)]);
});

test('合并不会产生长度 0 的块', () => {
  const s = st(100, [noId(0, 10), used(1, 10, 10), used(2, 20, 10), used(3, 30, 10), noId(40, 60)]);
  for (const id of [1, 2, 3]) {
    const r = free(s, id);
    assert.equal(r.ok, true);
    for (const block of r.state.blocks) {
      assert.ok(block.size > 0, `出现长度 ${block.size} 的块：${layout(r.state).join(' ')}`);
    }
  }
});

test('右边先合并、左边再合并时下标不错位', () => {
  const s = st(100, [used(1, 0, 10), noId(10, 20), used(2, 30, 10), used(3, 40, 10), noId(50, 50)]);
  const r = free(s, 3);
  assert.deepEqual(r.state.blocks, [used(1, 0, 10), noId(10, 20), used(2, 30, 10), noId(40, 60)]);
  assert.equal(checkInvariants(r.state).ok, true);
});

test('释放后 used 块的编号一个不少', () => {
  const s = st(100, [used(1, 0, 10), used(2, 10, 10), used(3, 20, 10), noId(30, 70)]);
  const r = free(s, 2);
  assert.deepEqual(r.state.blocks.filter((b) => b.state === 'used').map((b) => b.id), [1, 3]);
});

test('bad_id：从未申请的编号', () => {
  const s = createState(64);
  const r = free(s, 7);
  assert.equal(r.ok, false);
  assert.equal(r.reason, 'bad_id');
  assert.match(r.detail, /从未申请/);
  assert.deepEqual(r.state, s, '失败必须不改变状态');
});

test('bad_id：重复释放同一个块（第二次必须报错）', () => {
  const first = free(alloc(createState(64), 8, 1, 'first').state, 1);
  assert.equal(first.ok, true);

  const again = free(first.state, 1);
  assert.equal(again.ok, false);
  assert.equal(again.reason, 'bad_id');
  assert.match(again.detail, /已经释放过/);
  assert.deepEqual(again.state, first.state, '重复释放不能把别的块再释放一次');
});

test('bad_id：编号为 0、负数、小数、字符串、null、undefined、NaN', () => {
  const s = st(64, [used(1, 0, 8), noId(8, 56)]);
  for (const bad of [0, -1, 1.5, '1', null, undefined, NaN]) {
    const r = free(s, bad);
    assert.equal(r.ok, false, `id=${String(bad)} 应当失败`);
    assert.equal(r.reason, 'bad_id');
    assert.deepEqual(r.state, s);
  }
});

test('失败前后状态深相等（逐字段比对）', () => {
  const s = st(64, [used(1, 0, 8), noId(8, 56)]);
  const before = JSON.parse(JSON.stringify(s));
  const r = free(s, 9);
  assert.deepEqual(r.state.blocks, before.blocks);
  assert.equal(r.state.size, before.size);
  assert.deepEqual(r.state, s);
});

test('纯函数：不修改入参，成功时返回新对象', () => {
  const s = deepFreeze(st(64, [used(1, 0, 8), used(2, 8, 8), noId(16, 48)]));
  const snapshot = JSON.parse(JSON.stringify(s));

  const r = free(s, 1);
  assert.equal(r.ok, true);
  assert.deepEqual(s, snapshot, 'free 不能改动传入的 state');
  assert.notEqual(r.state, s);
  assert.notEqual(r.state.blocks, s.blocks);
});

test('合并出来的空闲块可以被下一次申请整块用上', () => {
  let state = createState(64);
  state = alloc(state, 16, 1, 'first').state; // [0,16)
  state = alloc(state, 16, 2, 'first').state; // [16,32)
  state = alloc(state, 32, 3, 'first').state; // [32,64)

  state = free(state, 1).state;
  const released = free(state, 2);
  assert.equal(released.ok, true);
  // 不合并的话这里只有两块 16 的空闲，申请不到 32
  assert.deepEqual(released.state.blocks.map((b) => [b.start, b.size, b.state]), [
    [0, 32, 'free'],
    [32, 32, 'used'],
  ]);

  const r = alloc(released.state, 32, 4, 'first');
  assert.equal(r.ok, true);
  assert.deepEqual(r.state.blocks.map((b) => [b.start, b.size, b.state]), [
    [0, 32, 'used'],
    [32, 32, 'used'],
  ]);
});

test('释放后的编号可以重新申请（重复只算 used 块）', () => {
  let state = alloc(createState(32), 8, 1, 'first').state;
  state = free(state, 1).state;
  const r = alloc(state, 8, 1, 'first');
  assert.equal(r.ok, true, `重新使用 id 1 被拒绝：${r.reason}`);
  assert.equal(r.state.blocks[0].id, 1);
});
