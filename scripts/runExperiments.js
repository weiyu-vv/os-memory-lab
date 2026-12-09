import assert from 'node:assert/strict';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { isDeepStrictEqual } from 'node:util';
import { pathToFileURL } from 'node:url';
import { cloneBlocks } from '../src/core/model.js';
import { alloc } from '../src/reference/allocator.js';
import { free } from '../src/reference/freeArea.js';
import { metrics } from '../src/reference/metrics.js';
import { checkInvariants, createState } from '../src/reference/model.js';

const caseIds = ['C1-fragment-fail', 'C2-divergence', 'C3-order-sensitive'];
const outputDir = new URL('../docs/traces/member2-results/', import.meta.url);

export async function loadScenarios() {
  const cases = await Promise.all(caseIds.map(async (caseId) => {
    const source = await readFile(new URL(`../cases/${caseId}.json`, import.meta.url), 'utf8');
    const scenario = JSON.parse(source);
    assert.equal(scenario.caseId, caseId, 'caseId 必须与文件名一致');
    return scenario;
  }));

  return cases.flatMap(({ variants = [], ...base }) => [base, ...variants.map((variant) => {
    const operationKeys = (ops) => ops.map(({ op, id, size }) => `${op}:${id}:${size ?? ''}`).sort();
    assert.deepEqual(operationKeys(variant.ops), operationKeys(base.ops), '顺序变体必须使用相同操作集合');
    return {
      caseId: `${base.caseId}-${variant.id}`,
      size: base.size,
      desc: variant.desc,
      ops: variant.ops,
    };
  })]);
}

function snapshot(state) {
  return { blocks: cloneBlocks(state.blocks), metrics: metrics(state) };
}

function diagnose(reason, { id, size }, before) {
  if (reason === 'no_fit') {
    assert(before.metrics.maxFreeBlock < size, 'no_fit 与申请前的最大空闲块矛盾');
    return before.metrics.freeTotal < size ? 'INSUFFICIENT_MEMORY' : 'EXTERNAL_FRAGMENTATION';
  }
  if (reason === 'bad_size') return 'INVALID_REQUEST';
  if (reason === 'duplicate_id') {
    return Number.isInteger(id) && id > 0 ? 'DUPLICATE_ID' : 'INVALID_REQUEST';
  }
  return null;
}

function assertValidState(state, location) {
  const report = checkInvariants(state);
  assert(report.ok, `${location} ${JSON.stringify(report.violations)}`);
}

function runStrategy({ caseId, size, ops }, strategy) {
  let state = createState(size);
  assertValidState(state, `${caseId}/${strategy}/0`);
  const trace = [{
    step: 0, op: 'init', id: null, size: null, ok: true, reason: null, blockId: null,
    ...snapshot(state),
  }];
  let unchangedFailures = 0;

  for (const [index, operation] of ops.entries()) {
    const step = index + 1;
    const location = `${caseId}/${strategy}/${step}`;
    const before = snapshot(state);
    const { op, id } = operation;
    const isAllocation = op === 'alloc';
    assert(isAllocation || op === 'free', `${location} 未知操作 ${op}`);
    const result = isAllocation ? alloc(state, operation.size, id, strategy) : free(state, id);
    assert.deepEqual(state, { size, blocks: before.blocks }, `${location} 操作修改了输入`);
    if (!result.ok) {
      assert.deepEqual(result.state, state, `${location} 失败操作改变了内存状态`);
      unchangedFailures++;
    }
    state = result.state;
    assert.equal(state.size, size, `${location} 操作改变了总容量`);
    assertValidState(state, location);

    const after = snapshot(state);
    const allocated = isAllocation && result.ok ? after.blocks.find((block) => block.id === id) : null;
    const selected = allocated ? before.blocks.find((block) => block.start === allocated.start) : null;
    const reason = result.reason ?? null;
    trace.push({
      step, op, id, size: operation.size ?? null, ok: result.ok, reason, blockId: result.blockId ?? null,
      diagnosis: diagnose(reason, operation, before),
      selected, allocated, before, ...after,
    });
  }

  return { caseId, strategy, trace, final: state, checks: { validStates: trace.length, unchangedFailures } };
}

export function compareStrategies(scenario) {
  assert(scenario.ops.length > 0 && scenario.ops.length <= 20, '每条序列必须包含 1 至 20 步');
  const ids = scenario.ops.filter(({ op }) => op === 'alloc').map(({ id }) => id);
  assert.equal(new Set(ids).size, ids.length, '同一序列中的申请编号不得复用');
  const first = runStrategy(scenario, 'first');
  const best = runStrategy(scenario, 'best');
  const firstLayoutDifference = first.trace.find(({ blocks }, i) =>
    !isDeepStrictEqual(blocks, best.trace[i].blocks))?.step ?? null;
  const firstResultDifference = first.trace.find(({ ok }, i) => ok !== best.trace[i].ok)?.step ?? null;
  return { caseId: scenario.caseId, size: scenario.size, firstLayoutDifference, firstResultDifference, first, best };
}

function interval({ start, size }) {
  return `[${start},${start + size})`;
}

function outcome({ op, ok, reason, diagnosis, allocated }) {
  if (op === 'init') return '初始';
  if (!ok) return `失败 ${diagnosis ?? reason}`;
  return allocated ? `成功 ${interval(allocated)}` : '成功';
}

function formatReport(reports) {
  const lines = [
    '# 成员二实验分叉表', '',
    '由 `npm run experiment` 从同次运行的 JSON 轨迹生成。两种策略分别从完整空闲区开始，使用同一条操作序列。', '',
    '布局分叉比较完整分区（含占用编号）。成败差异只比较 `ok`。每行指标按空闲总量、最大空闲块、空闲块个数、已分配量排列，均取操作后状态。', '',
    '| 序列 | 操作数 | 首次布局分叉 | 首次成败差异 | 首次成败差异的结果 |',
    '| --- | ---: | ---: | ---: | --- |',
  ];
  for (const report of reports) {
    const { caseId, first, best, firstLayoutDifference, firstResultDifference } = report;
    const step = firstResultDifference;
    const result = step === null ? '两种策略的成败逐步一致' :
      `First Fit ${outcome(first.trace[step])}，Best Fit ${outcome(best.trace[step])}`;
    lines.push(`| [${caseId}](${caseId}.json) | ${first.trace.length - 1} | ${firstLayoutDifference ?? '无'} | ${step ?? '无'} | ${result} |`);
  }

  for (const { caseId, first, best, firstLayoutDifference } of reports) {
    lines.push('', `## ${caseId}`, '');
    if (firstLayoutDifference !== null) {
      const { selected: firstSelected, before } = first.trace[firstLayoutDifference];
      const { selected: bestSelected } = best.trace[firstLayoutDifference];
      lines.push(`第 ${firstLayoutDifference} 步操作前最大空闲块为 ${before.metrics.maxFreeBlock}。First Fit 选中 ${interval(firstSelected)}，Best Fit 选中 ${interval(bestSelected)}。`, '');
    }
    lines.push('| 步骤 | 操作 | First Fit 结果 | First Fit 四项指标 | Best Fit 结果 | Best Fit 四项指标 | 布局相同 |',
      '| ---: | --- | --- | --- | --- | --- | --- |');
    const metricValues = ({ metrics: { freeTotal, maxFreeBlock, freeBlockCount, usedTotal } }) =>
      [freeTotal, maxFreeBlock, freeBlockCount, usedTotal].join(' / ');
    for (const firstStep of first.trace) {
      const { step, op, id, size } = firstStep;
      const bestStep = best.trace[step];
      const operation = op === 'init' ? '初始' : `\`${op} ${id}${size === null ? '' : ` ${size}`}\``;
      const same = isDeepStrictEqual(firstStep.blocks, bestStep.blocks) ? '是' : '否';
      lines.push(`| ${step} | ${operation} | ${outcome(firstStep)} | ${metricValues(firstStep)} | ${outcome(bestStep)} | ${metricValues(bestStep)} | ${same} |`);
    }
    lines.push('', `两种策略共检查 ${first.checks.validStates + best.checks.validStates} 个内存状态（含两次初始化），确认 ${first.checks.unchangedFailures + best.checks.unchangedFailures} 次失败保持原状态。`);
  }
  return `${lines.join('\n')}\n`;
}

async function main() {
  const reports = (await loadScenarios()).map(compareStrategies);
  await mkdir(outputDir, { recursive: true });
  for (const report of reports) {
    const path = new URL(`${report.caseId}.json`, outputDir);
    await writeFile(path, `${JSON.stringify(report, null, 2)}\n`, 'utf8');
    console.log(`${report.caseId}：首次布局分叉 ${report.firstLayoutDifference ?? '无'}，首次成败差异 ${report.firstResultDifference ?? '无'}`);
  }
  await writeFile(new URL('divergence.md', outputDir), formatReport(reports), 'utf8');
  console.log('轨迹和分叉表已生成到 docs/traces/member2-results/');
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  await main();
}
