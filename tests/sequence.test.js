/**
 * 整条序列的逐步校验（负责人：成员三 张雨轩）
 * 规范：docs/spec.md 第 6 节「每次操作之后都要检查一遍」
 *
 * free.test.js / metrics.test.js 盯单个模块；这里盯"连续操作"：
 * 每一步之后都不变量成立、失败操作不改状态、四项指标与块布局对得上。
 * 随机序列用固定种子，任何人重跑得到同一组结果。
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { createState, checkInvariants } from '../src/core/model.js';
import { alloc } from '../src/core/allocator.js';
import { free } from '../src/core/freeArea.js';
import { metrics } from '../src/core/metrics.js';

/** 线性同余伪随机：固定种子，结果可复现，不依赖 Math.random */
function lcg(seed) {
  let state = seed >>> 0;
  return () => {
    state = (Math.imul(1664525, state) + 1013904223) >>> 0;
    return state / 2 ** 32;
  };
}

/** 每一步之后都必须成立的检查 */
function assertStepOk(state, context) {
  const inv = checkInvariants(state);
  assert.equal(inv.ok, true, `${context} 不变量被破坏：${JSON.stringify(inv.violations)}`);

  const m = metrics(state);
  assert.equal(m.freeTotal + m.usedTotal, state.size, `${context} 指标不守恒`);
  assert.equal(
    m.freeBlockCount,
    state.blocks.filter((b) => b.state === 'free').length,
    `${context} 空闲块计数不一致`,
  );
  const sizes = state.blocks.filter((b) => b.state === 'free').map((b) => b.size);
  assert.equal(m.maxFreeBlock, sizes.length ? Math.max(...sizes) : 0, `${context} 最大空闲块算错`);
}

test('固定序列：申请、失败、重复释放、合并收尾，每步都查', () => {
  const ops = [
    { op: 'alloc', id: 1, size: 20 },
    { op: 'alloc', id: 2, size: 15 },
    { op: 'alloc', id: 3, size: 10 },
    { op: 'free', id: 2 }, // 无邻块
    { op: 'free', id: 2 }, // 重复释放 → bad_id
    { op: 'alloc', id: 4, size: 0 }, // 非法申请 → bad_size
    { op: 'alloc', id: 4, size: 15 }, // 复用刚释放的 15
    { op: 'free', id: 3 }, // 仅右合并
    { op: 'free', id: 4 }, // 仅右合并
    { op: 'free', id: 1 }, // 仅右合并，回到整块
    { op: 'alloc', id: 5, size: 100 }, // 整块占满
    { op: 'free', id: 5 }, // 释放干净
  ];
  const expected = ['ok', 'ok', 'ok', 'ok', 'bad_id', 'bad_size', 'ok', 'ok', 'ok', 'ok', 'ok', 'ok'];

  let state = createState(100);
  ops.forEach((operation, i) => {
    const r = operation.op === 'alloc'
      ? alloc(state, operation.size, operation.id, 'first')
      : free(state, operation.id);
    const label = `第 ${i + 1} 步 ${operation.op}(${operation.id}${operation.size ? `, ${operation.size}` : ''})`;

    if (expected[i] === 'ok') {
      assert.equal(r.ok, true, `${label} 应当成功，实际 ${r.reason}`);
    } else {
      assert.equal(r.ok, false, `${label} 应当失败`);
      assert.equal(r.reason, expected[i], `${label} 的 reason 不对`);
      assert.deepEqual(r.state, state, `${label} 失败却改了状态`);
    }

    state = r.state;
    assertStepOk(state, label);
  });

  assert.deepEqual(state.blocks, [{ id: null, start: 0, size: 100, state: 'free' }], '收尾应回到整块空闲');
});

test('随机序列：100 组 × 20 步，每步都不变量成立、指标守恒', () => {
  for (let seed = 1; seed <= 100; seed += 1) {
    const rand = lcg(seed);
    let state = createState(96);
    let nextId = 1;
    const live = [];

    for (let step = 0; step < 20; step += 1) {
      const doAlloc = live.length === 0 || rand() < 0.6;
      let r;
      let id;

      if (doAlloc) {
        id = nextId;
        nextId += 1;
        const size = 1 + Math.floor(rand() * 24);
        r = alloc(state, size, id, rand() < 0.5 ? 'first' : 'best');
        if (r.ok) live.push(id);
      } else {
        // 85% 释放真实存在的块，15% 故意释放不存在的编号
        id = rand() < 0.85 ? live[Math.floor(rand() * live.length)] : 999;
        r = free(state, id);
        if (r.ok) live.splice(live.indexOf(id), 1);
      }

      const label = `种子 ${seed} 第 ${step + 1} 步（${doAlloc ? 'alloc' : 'free'} ${id}）`;
      if (!r.ok) assert.deepEqual(r.state, state, `${label} 失败却改了状态`);

      state = r.state;
      assertStepOk(state, label);
    }

    assert.equal(
      state.blocks.filter((b) => b.state === 'used').map((b) => b.id).sort((a, b) => a - b).join(','),
      [...live].sort((a, b) => a - b).join(','),
      `种子 ${seed} 结束时，占用中的编号与预期不一致`,
    );
  }
});

test('随机序列：同一组操作重复跑两次，结果逐块相同', () => {
  const run = () => {
    const rand = lcg(20261211);
    let state = createState(80);
    for (let i = 0; i < 20; i += 1) {
      if (rand() < 0.6) {
        state = alloc(state, 1 + Math.floor(rand() * 18), i + 1, 'best').state;
      } else {
        state = free(state, 1 + Math.floor(rand() * (i + 1))).state;
      }
    }
    return state;
  };

  assert.deepEqual(run(), run());
});
