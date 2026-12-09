import assert from 'node:assert/strict';
import test from 'node:test';
import { compareStrategies, loadScenarios } from '../scripts/runExperiments.js';
import { alloc } from '../src/reference/allocator.js';
import { free } from '../src/reference/freeArea.js';
import { checkInvariants, createState } from '../src/reference/model.js';

const freeBlock = (start, size) => ({ id: null, start, size, state: 'free' });
const usedBlock = (id, start, size) => ({ id, start, size, state: 'used' });
const scenarios = await loadScenarios();
const [c1, c2, c3, pooled] = scenarios.map(compareStrategies);

test('两种实验策略共用切分、整块分配和输入纯函数约定', () => {
  const initial = createState(100);
  Object.freeze(initial.blocks[0]);
  Object.freeze(initial.blocks);
  Object.freeze(initial);
  for (const strategy of ['first', 'best']) {
    const split = alloc(initial, 40, 1, strategy);
    assert.deepEqual(split.state.blocks, [usedBlock(1, 0, 40), freeBlock(40, 60)]);
    const exact = alloc(split.state, 60, 2, strategy);
    assert.deepEqual(exact.state.blocks, [usedBlock(1, 0, 40), usedBlock(2, 40, 60)]);
    assert.equal(checkInvariants(exact.state).ok, true);
  }
  assert.deepEqual(initial, createState(100));
});

for (const size of [0, -1, 1.5, 101]) {
  test(`两种策略均拒绝非法申请量 ${size} 并保持状态`, () => {
    const initial = createState(100);
    for (const strategy of ['first', 'best']) {
      assert.deepEqual(alloc(initial, size, 1, strategy), { ok: false, reason: 'bad_size', state: initial });
    }
  });
}

test('两种策略拒绝非法编号与当前已占用的编号', () => {
  for (const strategy of ['first', 'best']) {
    const { state } = alloc(createState(100), 40, 1, strategy);
    for (const id of [1, 0, -1, 1.5, '1', undefined]) {
      assert.deepEqual(alloc(state, 10, id, strategy), { ok: false, reason: 'duplicate_id', state });
    }
  }
});

test('重复释放和无效编号保持状态', () => {
  const initial = createState(100);
  const { state } = alloc(initial, 40, 1, 'best');
  const released = free(state, 1);
  assert.deepEqual(released.state, initial);
  for (const id of [1, 2, '1', undefined]) {
    assert.deepEqual(free(released.state, id), { ok: false, reason: 'bad_id', state: released.state });
  }
});

const mergeCases = [
  ['仅左侧', [freeBlock(0, 20), usedBlock(1, 20, 10), usedBlock(2, 30, 20)],
    [freeBlock(0, 30), usedBlock(2, 30, 20)]],
  ['仅右侧', [usedBlock(2, 0, 20), usedBlock(1, 20, 10), freeBlock(30, 20)],
    [usedBlock(2, 0, 20), freeBlock(20, 30)]],
  ['两侧', [freeBlock(0, 20), usedBlock(1, 20, 10), freeBlock(30, 20)], [freeBlock(0, 50)]],
];
for (const [direction, blocks, expected] of mergeCases) {
  test(`释放会合并${direction}相邻空闲区`, () => {
    const state = { size: 50, blocks };
    const before = structuredClone(state);
    assert.equal(checkInvariants(state).ok, true);
    const result = free(state, 1);
    assert.equal(result.ok, true);
    assert.deepEqual(result.state.blocks, expected);
    assert.equal(checkInvariants(result.state).ok, true);
    assert.deepEqual(state, before);
  });
}

const invalidLayouts = [
  ['重叠', 40, [usedBlock(1, 0, 20), usedBlock(2, 10, 20)], 'I1'],
  ['缝隙', 40, [usedBlock(1, 0, 10), usedBlock(2, 20, 10)], 'I1'],
  ['总长度错误', 40, [freeBlock(0, 30)], 'I2'],
  ['相邻空闲', 40, [freeBlock(0, 10), freeBlock(10, 30)], 'I3'],
  ['重复编号', 40, [usedBlock(1, 0, 10), usedBlock(1, 10, 30)], 'I4'],
];
for (const [label, size, blocks, rule] of invalidLayouts) {
  test(`实验不变量检查可识别${label}`, () => {
    const report = checkInvariants({ size, blocks });
    assert.equal(report.ok, false);
    assert(report.violations.some((violation) => violation.rule === rule));
  });
}

test('C1 第 7 步首次分叉，第 8 步 First Fit 因外部碎片失败，第 9 步两者成功', () => {
  assert.equal(c1.firstLayoutDifference, 7);
  assert.equal(c1.firstResultDifference, 8);
  const first = c1.first.trace[8];
  const best = c1.best.trace[8];
  assert.equal(first.before.metrics.freeTotal, 45);
  assert.equal(first.before.metrics.maxFreeBlock, 25);
  assert.equal(first.before.metrics.freeBlockCount, 2);
  assert.equal(first.diagnosis, 'EXTERNAL_FRAGMENTATION');
  assert.deepEqual(first.blocks, first.before.blocks);
  assert.equal(best.before.metrics.freeTotal, 45);
  assert.equal(best.before.metrics.maxFreeBlock, 40);
  assert.deepEqual(best.allocated, usedBlock(6, 0, 35));
  assert.equal(c1.first.trace[9].ok, true);
  assert.equal(c1.best.trace[9].ok, true);
});

test('C2 第 8 步合并后的最大块分别为 55 和 50，只有 First Fit 能申请 55', () => {
  assert.equal(c2.firstLayoutDifference, 7);
  assert.equal(c2.firstResultDifference, 9);
  assert.equal(c2.first.trace[8].metrics.maxFreeBlock, 55);
  assert.equal(c2.best.trace[8].metrics.maxFreeBlock, 50);
  assert.deepEqual(c2.first.trace[9].allocated, usedBlock(6, 20, 55));
  assert.equal(c2.best.trace[9].diagnosis, 'EXTERNAL_FRAGMENTATION');
});

test('C3 的相同空闲块取低地址并精确匹配，总量不足失败后仍可向右合并', () => {
  assert.equal(c3.firstLayoutDifference, null);
  assert.equal(c3.firstResultDifference, null);
  for (const { trace } of [c3.first, c3.best]) {
    assert.deepEqual(trace[8].before.blocks.filter(({ state }) => state === 'free'),
      [freeBlock(0, 20), freeBlock(30, 20)]);
    assert.deepEqual(trace[8].allocated, usedBlock(6, 0, 20));
    assert.deepEqual(trace[8].blocks.filter(({ state }) => state === 'free'), [freeBlock(30, 20)]);
    assert.equal(trace[9].diagnosis, 'INSUFFICIENT_MEMORY');
    assert.deepEqual(trace[9].blocks, trace[9].before.blocks);
    assert.deepEqual(trace[10].blocks.filter(({ state }) => state === 'free'), [freeBlock(20, 30)]);
    assert.deepEqual(trace[11].allocated, usedBlock(8, 20, 30));
  }
});

test('C3 的先集中释放变体同时改变两种策略对 21 和 30 单位的申请结果', () => {
  assert.equal(pooled.firstLayoutDifference, null);
  assert.equal(pooled.firstResultDifference, null);
  for (const { trace } of [pooled.first, pooled.best]) {
    assert.deepEqual(trace[8].blocks.filter(({ state }) => state === 'free'), [freeBlock(0, 50)]);
    assert.deepEqual(trace[10].allocated, usedBlock(7, 20, 21));
    assert.equal(trace[11].diagnosis, 'INSUFFICIENT_MEMORY');
  }
});

test('各条轨迹从等价整块空闲状态开始，每一步符合不变量且前后快照连续', () => {
  let checkedOperations = 0;
  let unchangedFailures = 0;
  for (const { size, first, best } of [c1, c2, c3, pooled]) {
    assert.deepEqual(first.trace[0].blocks, createState(size).blocks);
    assert.deepEqual(first.trace[0], best.trace[0]);
    assert.notEqual(first.trace[0].blocks, best.trace[0].blocks);
    for (const { trace, checks } of [first, best]) {
      assert.equal(checks.validStates, trace.length);
      for (const [step, entry] of trace.entries()) {
        assert.equal(checkInvariants({ size, blocks: entry.blocks }).ok, true);
        if (step === 0) continue;
        checkedOperations++;
        assert.deepEqual(entry.before.blocks, trace[step - 1].blocks);
        assert.deepEqual(entry.before.metrics, trace[step - 1].metrics);
        if (!entry.ok) {
          assert.deepEqual(entry.blocks, entry.before.blocks);
          assert.deepEqual(entry.metrics, entry.before.metrics);
          unchangedFailures++;
        }
      }
    }
  }
  assert.equal(checkedOperations, 80);
  assert.equal(unchangedFailures, 6);
});

test('C1 的模型辅助理论推演与两条程序轨迹逐步一致', () => {
  // 排序后的全布局用 编号:始址-末址 表示，f 表示空闲区。
  const common = [
    ['f:0-100', '100/100/1/0', null, null],
    ['1:0-40 f:40-100', '60/60/1/40', null, 0],
    ['1:0-40 2:40-50 f:50-100', '50/50/1/50', null, 40],
    ['1:0-40 2:40-50 3:50-75 f:75-100', '25/25/1/75', null, 50],
    ['1:0-40 2:40-50 3:50-75 4:75-100', '0/0/0/100', null, 75],
    ['f:0-40 2:40-50 3:50-75 4:75-100', '40/40/1/60', null, null],
    ['f:0-40 2:40-50 f:50-75 4:75-100', '65/40/2/35', null, null],
  ];
  const expected = {
    first: [...common,
      ['5:0-20 f:20-40 2:40-50 f:50-75 4:75-100', '45/25/2/55', null, 0],
      ['5:0-20 f:20-40 2:40-50 f:50-75 4:75-100', '45/25/2/55', 'no_fit', null],
      ['5:0-20 7:20-25 f:25-40 2:40-50 f:50-75 4:75-100', '40/25/2/60', null, 20],
    ],
    best: [...common,
      ['f:0-40 2:40-50 5:50-70 f:70-75 4:75-100', '45/40/2/55', null, 50],
      ['6:0-35 f:35-40 2:40-50 5:50-70 f:70-75 4:75-100', '10/5/2/90', null, 0],
      ['6:0-35 7:35-40 2:40-50 5:50-70 f:70-75 4:75-100', '5/5/1/95', null, 35],
    ],
  };

  for (const { strategy, trace } of [c1.first, c1.best]) {
    assert.equal(trace.length, expected[strategy].length);
    for (const { step, blocks, metrics, ok, reason, allocated } of trace) {
      const layout = blocks.map(({ id, start, size }) => `${id ?? 'f'}:${start}-${start + size}`).join(' ');
      const { freeTotal, maxFreeBlock, freeBlockCount, usedTotal } = metrics;
      const totals = [freeTotal, maxFreeBlock, freeBlockCount, usedTotal].join('/');
      const row = expected[strategy][step];
      assert.deepEqual([layout, totals, reason, allocated?.start ?? null], row, `${strategy} 第 ${step} 步`);
      assert.equal(ok, row[2] === null, `${strategy} 第 ${step} 步操作成败`);
    }
  }
});
