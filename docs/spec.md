# 内存模型与规则

> 维护人：**田小川（成员一）**。本文是全部实现的唯一依据，代码与本文冲突时以本文为准。
> 版本：`v1.0`（定稿）　日期：2026-12-03
> 修改方式：改本文 → 在文末「版本记录」加一行 → 通知全组。禁止只改代码不改本文。

## 1 范围与简化假设

- 一块**大小固定**的连续内存，容量 `size`（正整数，建议 64～256），地址区间 `[0, size)`。
- 只做**连续**分配；**不计**管理开销（空闲表、位图都不占空间）。
- **不做紧缩**（compaction）。这正是外部碎片产生的根本原因。
- 操作**串行**执行，无并发；每组操作序列**不超过 20 步**（定稿：任何参与比较的案例都不放宽；`presets.json` 里若放超过 20 步的演示案例，必须在该案例里写 `note` 标明"仅演示，不作实验证据"）。
- 申请使用**唯一编号**（正整数，全组内不重复）。
- 不模拟页、段、交换、I/O，也不模拟真实硬件。

## 2 块的表示

块（block）是唯一的数据结构：

```js
{ id: number | null, start: number, size: number, state: 'free' | 'used' }
```

- 地址用**半开区间** `[start, start + size)`，`end = start + size` 不属于块内。相邻关系用 `a.start + a.size === b.start` 判断，不留 ±1 的争议。
- `state === 'free'` 时 `id === null`；`state === 'used'` 时 `id` 为正整数。
- 状态对象：`{ size, blocks: Block[] }`，`blocks` 按 `start` **严格递增**。

**块必须铺满整个地址空间**，空闲区也是块，块之间不留缝隙：

```
blocks[0].start === 0
blocks[i].start + blocks[i].size === blocks[i + 1].start
blocks[last].start + blocks[last].size === size
```

## 3 操作

两个操作都是**纯函数**：接收状态、返回新状态，不修改入参。返回值统一为

```js
{ ok: true,  state, blockId? }              // 成功
{ ok: false, state, reason, detail? }       // 失败，state 与入参深相等
```

### 3.1 `alloc(size, id)`

1. **校验**（顺序不可调换，顺序决定 `reason`）：
   - `size` 非正整数，或大于总容量 → `bad_size`
   - `id` 非正整数 → `bad_id`
   - `id` 已是某个 `used` 块的编号 → `duplicate_id`
2. **选块**：按策略选一个 `size >= request` 的空闲块（见第 4 节）。没有候选 → `no_fit`。
3. **切分**：候选块区间 `[s, s + L)`，`L >= request`。
   - `L === request`：整块转为 `used`。
   - `L > request`：**低地址**部分 `[s, s + request)` 转为 `used`，剩余 `[s + request, s + L)` 保持 `free`。
4. 返回新状态；`blockId` 为被分配的块 id。

### 3.2 `free(id)`

1. **校验**：`id` 存在且状态为 `used`，否则 `bad_id`（覆盖"从未分配"和"已释放过"两种情况）。
2. 该块转为 `free`，`id` 置 `null`。
3. **合并**：
   - 若左邻是 `free`，与左邻合并；
   - 若右邻是 `free`，与右邻合并；
   - 合并后继续检查，直到两侧都不是 `free`。一次释放**最多触发两次合并**（左、右各一次）。
4. 返回新状态。

## 4 策略

| 策略 | 标识 | 规则 |
| --- | --- | --- |
| 首次适应 | `first` | 按 `start` 递增扫描，取**第一个** `size >= request` 的空闲块 |
| 最佳适应 | `best` | 取所有 `size >= request` 的空闲块中**最小**者；**同大小取 start 最小者**（低地址） |

- 选块逻辑单独实现：`pickFirstFit(blocks, request)`、`pickBestFit(blocks, request)`，返回**块数组下标**或 `-1`。
- 两个策略必须能在**相同初始状态、相同操作序列**下运行，这是比较公平性的前提。

## 5 失败原因

| `reason` | 触发条件 | 状态是否改变 |
| --- | --- | --- |
| `no_fit` | 没有足够大的空闲块（可能空闲总量够、单个块不够） | 否 |
| `bad_size` | `size <= 0`、非整数、或超过总容量 | 否 |
| `bad_id` | `free` 的 id 不存在 / 已释放 / 从未分配；或 `alloc` 的 id 不是正整数 | 否 |
| `duplicate_id` | `alloc` 的 id 已被占用 | 否 |
| `overlap` | 内部错误：检测到块重叠，仅用于断言，正常流程不应出现 | 否 |

**失败操作绝不改变状态。** 这是题面的硬要求，也是测试里必须断言的：失败前后的 `blocks` 必须逐项相等。

## 6 不变量

| 编号 | 内容 |
| --- | --- |
| I1 | 块按 `start` 递增且首尾相接铺满 `[0, size)`（见第 2 节三条等式） |
| I2 | 守恒：`Σ blocks[i].size === size`，且 `usedTotal + freeTotal === size` |
| I3 | 相邻的空闲块不并存（任何两个相邻块不能都是 `free`） |
| I4 | `used` 块的 `id` 非空且全局唯一 |

`checkInvariants(state)` 返回 `{ ok, violations }`，`violations` 每项为 `{ rule: 'I2', at: 24, detail: '总长 56 ≠ 64' }`，`at` 指向出问题的起始地址，便于在布局图上定位。

**每次操作之后都要检查一遍。** 检查器本身要有反例测试：至少构造 4 个故意破坏不变量的状态（重叠、有缝隙、总长错、相邻空闲），验证检查器能报出来。检查器报不出的坏状态，等于没有检查器。

## 7 指标

| 指标 | 定义 | 作用 |
| --- | --- | --- |
| `freeTotal` | 所有 `free` 块 `size` 之和 | 空闲总量 |
| `maxFreeBlock` | `free` 块中最大的 `size`；无 `free` 块时为 `0` | 单次申请的上限 |
| `freeBlockCount` | `free` 块个数 | 碎片化程度 |
| `usedTotal` | `size - freeTotal` | 已分配量 |

**四个指标必须分开报告。** 禁止合成"利用率""碎片率"之类的单一数字——把 `freeTotal`、`maxFreeBlock`、`best` 混成一个指标，正是题面要求模型犯、也要求我们识别的错误。

## 8 轨迹（trace）

每次操作产生一条记录，`step` 从 0 开始（第 0 步是初始状态）：

```json
{
  "step": 1,
  "op": "alloc",
  "id": 1,
  "size": 8,
  "ok": true,
  "reason": null,
  "blockId": 1,
  "blocks": [{ "id": 1, "start": 0, "size": 8, "state": "used" },
             { "id": null, "start": 8, "size": 56, "state": "free" }],
  "metrics": { "freeTotal": 56, "maxFreeBlock": 56, "freeBlockCount": 1, "usedTotal": 8 }
}
```

- `blocks` 是该步操作**之后**的完整快照（不是增量）。
- 一份 trace 同时用于三处：人工推演表、页面回放、报告附录。**三者必须同源**，不许各写一份。

## 9 案例文件格式

`cases/*.json`：

```json
{
  "caseId": "C1-fragment-fail",
  "size": 100,
  "desc": "一句话说明这组序列要证明什么",
  "expect": "预期结论，跑之前先写下来",
  "ops": [
    { "op": "alloc", "id": 1, "size": 20 },
    { "op": "free", "id": 1 }
  ]
}
```

- `alloc` 必须带显式 `id`（不复用、不自动编号），否则两个成员的序列无法互相对照。
- `ops` 长度不超过 20。`expect` 在运行**之前**填，跑完再补充实测结论。

## 10 定稿决定（v1.0，四条待定全部已决）

| 待定问题 | 决定 | 理由 |
| --- | --- | --- |
| `size` 超过总容量归哪个 reason | `bad_size` | `no_fit` 必须**只**表示"空闲总量够、单个空闲块不够"，这是本题要证明的核心现象；把"申请量本身非法"也记成 `no_fit`，C1 案例的失败判定就失去意义 |
| 初始状态是否允许非整块空闲 | 只允许整块空闲 | 两策略可比的前提；否则"初始布局"成为第三个变量，报告要多解释一层，而题面只要求比较策略 |
| 释放不存在的 id 是否区分"从未分配" | 不区分，统一 `bad_id` | `reason` 只保留 5 个值，多一个就是噪音；需要区分时写进 `detail` |
| `ops` 上限 20 还是 40 | 20，不放宽 | 题面硬要求；演示用预置案例可超 20 步，但必须标 `note` 且不得作为实验证据 |

## 版本记录

| 版本 | 日期 | 修改人 | 内容 |
| --- | --- | --- | --- |
| v0.1 | 2026-12-02 | lead | 初稿：范围、块模型、操作、策略、失败原因、不变量、指标、trace、案例格式 |
| v1.0 | 2026-12-03 | 田小川 | 定稿：四条待定全部决定（见第 10 节）；细化 `alloc` 的校验顺序，拆分 `bad_id` 与 `duplicate_id`；确认 `ops` 上限 20 不放宽 |
