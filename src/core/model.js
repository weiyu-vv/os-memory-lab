/**
 * 块模型与不变量检查
 * 负责人：成员一　规范：docs/spec.md 第 2、6 节
 *
 * @typedef {{ id: number|null, start: number, size: number, state: 'free'|'used' }} Block
 * @typedef {{ size: number, blocks: Block[] }} MemState
 * @typedef {{ ok: boolean, violations: { rule: string, at: number, detail: string }[] }} InvariantReport
 */

/** 建初始状态：整块空闲（spec 第 2 节） */
export function createState(size) {
  if (!Number.isInteger(size) || size <= 0) {
    throw new Error(`createState: size 必须是正整数，收到 ${size}`);
  }
  return { size, blocks: [{ id: null, start: 0, size, state: 'free' }] };
}

/** 深拷贝块数组，避免调用方拿到内部引用后再改动 */
export function cloneBlocks(blocks) {
  return blocks.map((b) => ({ ...b }));
}

/** 按 id 找 used 块的下标，找不到返回 -1 */
export function indexOfBlock(blocks, id) {
  return blocks.findIndex((b) => b.state === 'used' && b.id === id);
}

/** 空闲块的起始地址列表，调试与 UI 用 */
export function freeBlocks(blocks) {
  return blocks.filter((b) => b.state === 'free');
}

/**
 * 检查 I1–I4（spec 第 6 节）
 * @param {MemState} state
 * @returns {InvariantReport}
 */
export function checkInvariants(state) {
  const violations = [];
  const blocks = Array.isArray(state?.blocks) ? state.blocks : [];
  const size = state?.size;

  if (!Number.isInteger(size) || size <= 0) {
    violations.push({ rule: 'I2', at: 0, detail: `总容量非法：${size}` });
  }
  if (blocks.length === 0) {
    violations.push({ rule: 'I1', at: 0, detail: '没有任何块，地址空间未被铺满' });
    return { ok: false, violations };
  }

  // I1：首块从 0 开始
  if (blocks[0].start !== 0) {
    violations.push({ rule: 'I1', at: 0, detail: `首块起点是 ${blocks[0].start}，应为 0` });
  }

  for (let i = 0; i < blocks.length; i += 1) {
    const b = blocks[i];
    if (!Number.isInteger(b.start) || b.start < 0) {
      violations.push({ rule: 'I1', at: b.start, detail: `块起点非法：${b.start}` });
    }
    if (!Number.isInteger(b.size) || b.size <= 0) {
      violations.push({ rule: 'I1', at: b.start, detail: `块长度非法：${b.size}` });
    }

    if (i > 0) {
      const prev = blocks[i - 1];
      const prevEnd = prev.start + prev.size;
      if (b.start < prevEnd) {
        violations.push({
          rule: 'I1',
          at: b.start,
          detail: `与上一块重叠：上一块到 ${prevEnd}，本块从 ${b.start} 开始`,
        });
      } else if (b.start > prevEnd) {
        violations.push({
          rule: 'I1',
          at: prevEnd,
          detail: `块之间有缝隙：[${prevEnd}, ${b.start}) 无人占用`,
        });
      }
      // I3：相邻空闲块必须已合并
      if (prev.state === 'free' && b.state === 'free') {
        violations.push({ rule: 'I3', at: b.start, detail: '相邻的两个空闲块未合并' });
      }
    }

    // I4：状态与 id 的对应关系
    if (b.state === 'used') {
      if (!Number.isInteger(b.id) || b.id <= 0) {
        violations.push({ rule: 'I4', at: b.start, detail: `已分配块的 id 非法：${b.id}` });
      }
    } else if (b.state === 'free') {
      if (b.id !== null) {
        violations.push({ rule: 'I4', at: b.start, detail: `空闲块的 id 应为 null，实际是 ${b.id}` });
      }
    } else {
      violations.push({ rule: 'I4', at: b.start, detail: `未知的块状态：${b.state}` });
    }
  }

  // I1：末块收在 size
  const last = blocks[blocks.length - 1];
  const lastEnd = last.start + last.size;
  if (lastEnd !== size) {
    violations.push({ rule: 'I1', at: lastEnd, detail: `末块终点是 ${lastEnd}，应为 ${size}` });
  }

  // I2：块长之和等于容量，且已分配 + 空闲 = 容量
  let sum = 0;
  let usedTotal = 0;
  let freeTotal = 0;
  for (const b of blocks) {
    if (!Number.isFinite(b.size)) continue;
    sum += b.size;
    if (b.state === 'used') usedTotal += b.size;
    else if (b.state === 'free') freeTotal += b.size;
  }
  if (sum !== size) {
    violations.push({ rule: 'I2', at: lastEnd, detail: `块长之和 ${sum} ≠ 总容量 ${size}` });
  }
  if (usedTotal + freeTotal !== size) {
    violations.push({
      rule: 'I2',
      at: 0,
      detail: `已分配 ${usedTotal} + 空闲 ${freeTotal} ≠ 总容量 ${size}`,
    });
  }

  // I4：id 全局唯一
  const seen = new Map();
  for (const b of blocks) {
    if (b.state !== 'used' || !Number.isInteger(b.id)) continue;
    if (seen.has(b.id)) {
      violations.push({
        rule: 'I4',
        at: b.start,
        detail: `id ${b.id} 重复出现，上一次在 ${seen.get(b.id)}`,
      });
    } else {
      seen.set(b.id, b.start);
    }
  }

  violations.sort((a, b) => a.at - b.at);
  return { ok: violations.length === 0, violations };
}
