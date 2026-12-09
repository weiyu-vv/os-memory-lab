import { alloc } from '../core/allocator.js';
import { free } from '../core/freeArea.js';
import { metrics } from '../core/metrics.js';
import { checkInvariants, cloneBlocks, createState } from '../core/model.js';
import { free as referenceFree } from '../reference/freeArea.js';
import { metrics as referenceMetrics } from '../reference/metrics.js';

export const strategies = ['first', 'best'];
export const maxSteps = 20;

// Only substitute the known placeholders. Surface errors in implemented modules.
function selectImplementation(name, implementation, reference, probe) {
  try {
    probe(implementation);
    return { run: implementation, source: 'core' };
  } catch (error) {
    if (!error.message?.startsWith(`TODO(成员三): ${name} 未实现`)) throw error;
    return { run: reference, source: 'reference' };
  }
}

export function createEngine() {
  const released = selectImplementation('free', free, referenceFree, (run) =>
    run(alloc(createState(2), 1, 1).state, 1));
  const measured = selectImplementation('metrics', metrics, referenceMetrics, (run) =>
    run(createState(1)));
  return {
    free: released.run,
    metrics: measured.run,
    sources: { allocator: 'core', free: released.source, metrics: measured.source },
  };
}

export function parseOperations(input) {
  const operations = [];
  input.split('\n').forEach((line, index) => {
    const trimmed = line.trim();
    if (!trimmed) return;
    const [op, ...values] = trimmed.split(/\s+/);
    const length = { alloc: 2, free: 1 }[op];
    if (typeof length !== 'number' || values.length !== length) {
      throw new Error(`第 ${index + 1} 行格式有误。请输入 alloc 编号 大小 或 free 编号。`);
    }
    const [id, size] = values.map(Number);
    if ([id, size].some((value) => value !== undefined &&
      (!Number.isFinite(value) || (Number.isInteger(value) && !Number.isSafeInteger(value))))) {
      throw new Error(`第 ${index + 1} 行含无效数字或超出安全整数范围的值。`);
    }
    operations.push(op === 'alloc' ? { op, id, size } : { op, id });
  });
  if (operations.length > maxSteps) throw new Error(`每组操作最多 ${maxSteps} 步。`);
  return operations;
}

export function sameLayout(left, right) {
  return left.length === right.length && left.every(({ state, id, size, start }, i) => {
    const other = right[i];
    return state === other.state && id === other.id && size === other.size && start === other.start;
  });
}

function snapshot(engine, state, step, operation, result, before) {
  const { op, id = null, size = null } = operation;
  const { ok, reason = null, blockId = null, detail = null } = result;
  const entry = {
    step, op, id, size, ok, reason, blockId, detail,
    blocks: cloneBlocks(state.blocks),
    metrics: engine.metrics(state),
    invariants: checkInvariants(state),
  };
  if (reason === 'no_fit') {
    entry.diagnosis = before.metrics.freeTotal >= size ? 'EXTERNAL_FRAGMENTATION' : 'INSUFFICIENT_MEMORY';
  }
  if (ok && op === 'free') {
    const released = before.blocks.find((block) => block.id === id);
    const releasedEnd = released.start + released.size;
    // 只认「真的变大了」的空闲块：释放块自己也是空闲块，不排除会把自己当成合并结果
    const merged = entry.blocks.find((block) => block.state === 'free'
      && block.start <= released.start && block.start + block.size >= releasedEnd
      && (block.start < released.start || block.start + block.size > releasedEnd));
    if (merged) {
      entry.merge = {
        left: merged.start < released.start,
        right: merged.start + merged.size > released.start + released.size,
        block: merged,
      };
    }
  }
  return entry;
}

export function createSession(engine, scenario) {
  const strategiesState = Object.fromEntries(strategies.map((strategy) => {
    const state = createState(scenario.size);
    const trace = [snapshot(engine, state, 0, { op: 'init' }, { ok: true })];
    return [strategy, { state, trace }];
  }));
  return { scenario, strategies: strategiesState, step: 0 };
}

export function advance(engine, session) {
  const operation = session.scenario.ops[session.step];
  if (!operation) return;
  const entries = strategies.map((strategy) => {
    const { state, trace } = session.strategies[strategy];
    const before = trace.at(-1);
    const { op, id, size } = operation;
    const result = op === 'alloc' ? alloc(state, size, id, strategy) : engine.free(state, id);
    const entry = snapshot(engine, result.state, session.step + 1, operation, result, before);
    if (!entry.ok && (result.state.size !== session.scenario.size || !sameLayout(before.blocks, entry.blocks))) {
      throw new Error('失败操作改变了内存状态。');
    }
    return { entry, state: result.state, trace };
  });
  session.step++;
  entries.forEach(({ entry, state, trace }, index) => {
    trace.push(entry);
    session.strategies[strategies[index]].state = state;
  });
}
