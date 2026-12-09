/**
 * 页面逻辑层（src/ui/simulation.js）的单元测试
 * 负责人：成员四（商铮文）　规范：docs/spec.md 第 3、6、7 节
 *
 * 这一层不碰 DOM，可以在 Node 下直接跑。页面上「点了按钮看到什么」全由它决定，
 * 所以它必须有测试兜底：否则演示的正确性只能靠手点。
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  createEngine, createSession, advance, parseOperations, sameLayout, maxSteps,
} from '../src/ui/simulation.js';

const engine = createEngine();

function runAll(scenario) {
  const session = createSession(engine, scenario);
  for (let i = 0; i < scenario.ops.length; i += 1) advance(engine, session);
  return session;
}

function loadCase(name) {
  return JSON.parse(readFileSync(new URL(`../cases/${name}.json`, import.meta.url), 'utf8'));
}

test('parseOperations：解析 alloc 与 free，保持顺序并忽略空行', () => {
  const ops = parseOperations('alloc 1 20\nfree 1\n\n  alloc 2 5  ');
  assert.deepEqual(ops, [
    { op: 'alloc', id: 1, size: 20 },
    { op: 'free', id: 1 },
    { op: 'alloc', id: 2, size: 5 },
  ]);
});

test('parseOperations：格式错误、非数字、超过 20 步都拒绝', () => {
  assert.throws(() => parseOperations('alloc 1'), /第 1 行格式有误/);
  assert.throws(() => parseOperations('free 1 2'), /格式有误/);
  assert.throws(() => parseOperations('alloc abc 10'), /无效数字/);
  const tooMany = Array.from({ length: maxSteps + 1 }, (_, i) => `alloc ${i + 1} 1`).join('\n');
  assert.throws(() => parseOperations(tooMany), /最多 20 步/);
});

test('advance：两条策略同步推进，每一步都满足不变量且指标齐全', () => {
  const scenario = loadCase('C1-fragment-fail');
  const session = createSession(engine, scenario);
  assert.equal(session.strategies.first.trace.length, 1, '初始应有第 0 步快照');
  assert.equal(session.step, 0);

  advance(engine, session);
  assert.equal(session.step, 1);
  assert.equal(session.strategies.first.trace.length, 2);
  assert.equal(session.strategies.best.trace.length, 2);

  const full = runAll(scenario);
  assert.equal(full.step, scenario.ops.length);

  for (const strategy of ['first', 'best']) {
    const { trace } = full.strategies[strategy];
    assert.equal(trace.length, scenario.ops.length + 1);
    trace.forEach((entry) => {
      assert.equal(entry.invariants.ok, true, `${strategy} 第 ${entry.step} 步破坏了不变量`);
      assert.deepEqual(
        Object.keys(entry.metrics).sort(),
        ['freeBlockCount', 'freeTotal', 'maxFreeBlock', 'usedTotal'].sort(),
      );
    });
  }
});

test('advance：no_fit 不改状态，并区分外部碎片与内存不足', () => {
  // 总量 60：释放后空闲 40，但最大空闲块只有 20，申请 30 必然失败
  const scenario = {
    size: 60,
    ops: [
      { op: 'alloc', id: 1, size: 20 },
      { op: 'alloc', id: 2, size: 20 },
      { op: 'free', id: 1 },
      { op: 'alloc', id: 3, size: 30 },
    ],
  };
  const session = createSession(engine, scenario);
  for (let i = 0; i < 3; i += 1) advance(engine, session);
  const before = session.strategies.first.trace.at(-1);

  advance(engine, session);
  const step = session.strategies.first.trace.at(-1);
  assert.equal(step.ok, false);
  assert.equal(step.reason, 'no_fit');
  assert.equal(step.diagnosis, 'EXTERNAL_FRAGMENTATION', '空闲总量够、单个块不够 → 外部碎片');
  assert.deepEqual(step.blocks, before.blocks, '失败操作不得改动内存布局');
  assert.equal(step.metrics.freeTotal, 40);
  assert.equal(step.metrics.maxFreeBlock, 20);

  // 同样的失败原因，但总量确实不够时要给另一个诊断
  const small = runAll({ size: 20, ops: [{ op: 'alloc', id: 1, size: 20 }, { op: 'alloc', id: 2, size: 10 }] });
  const last = small.strategies.first.trace.at(-1);
  assert.equal(last.reason, 'no_fit');
  assert.equal(last.diagnosis, 'INSUFFICIENT_MEMORY');
});

test('advance：释放时的三种合并都被记录', () => {
  const cases = [
    ['merge-left', { left: true, right: false }, { start: 0, size: 40 }],
    ['merge-right', { left: false, right: true }, { start: 0, size: 40 }],
    ['merge-both', { left: true, right: true }, { start: 0, size: 60 }],
  ];
  for (const [name, flags, block] of cases) {
    const session = runAll(loadCase(name));
    const merged = session.strategies.first.trace.filter((entry) => entry.merge);
    assert.equal(merged.length, 1, `${name} 应恰好记录一次合并`);
    const { merge } = merged[0];
    assert.equal(merge.left, flags.left, `${name} 左侧标志不对`);
    assert.equal(merge.right, flags.right, `${name} 右侧标志不对`);
    assert.equal(merge.block.start, block.start, `${name} 合并起点不对`);
    assert.equal(merge.block.size, block.size, `${name} 合并长度不对`);
  }
});

test('sameLayout 判断布局一致；释放不存在的编号只报 bad_id 且不改状态', () => {
  const a = [{ id: 1, start: 0, size: 10, state: 'used' }];
  assert.equal(sameLayout(a, [...a]), true);
  assert.equal(sameLayout(a, [{ ...a[0], id: 2 }]), false);
  assert.equal(sameLayout(a, [{ ...a[0], size: 11 }]), false);

  const session = createSession(engine, { size: 40, ops: [{ op: 'alloc', id: 1, size: 10 }, { op: 'free', id: 99 }] });
  advance(engine, session);
  const before = session.strategies.first.trace.at(-1);
  advance(engine, session);
  const step = session.strategies.first.trace.at(-1);
  assert.equal(step.ok, false);
  assert.equal(step.reason, 'bad_id');
  assert.deepEqual(step.blocks, before.blocks);
  assert.equal(step.metrics.freeTotal, 30);
});
