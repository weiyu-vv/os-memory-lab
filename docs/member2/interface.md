# Best Fit 接口与集成

## 正式选块接口

`pickBestFit(blocks, request)` 接收完整块数组和一个正整数申请量。块字段为 `{ id, start, size, state }`，地址采用 `[start, start + size)`。空闲块的 `id` 为 `null`，占用块的 `id` 为正整数。完整状态为 `{ size, blocks }`，组内模型按 `start` 递增保存块。

函数逐块扫描空闲区，在满足 `size >= request` 的块中选大小最小的块。大小相同则比起始地址，取低地址。返回原数组下标，找不到可用块或申请量非法时返回 `-1`。扫描花费 `O(n)` 时间和 `O(1)` 额外空间，输入数组和块对象均保持原样。编号校验、切分和失败返回由调用方负责。

```js
import { pickBestFit } from '../../src/core/bestFit.js';

const state = {
  size: 75,
  blocks: [
    { id: null, start: 0, size: 40, state: 'free' },
    { id: 2, start: 40, size: 10, state: 'used' },
    { id: null, start: 50, size: 25, state: 'free' },
  ],
};

pickBestFit(state.blocks, 20);  // 2，对应 [50,75)
pickBestFit(state.blocks, 41);  // -1，没有单块容量达到 41
```

## 独立实验申请及失败诊断

实验调用 `alloc(state, size, id, 'best')`。以上例申请 `20`、编号 `5`，返回 `{ ok: true, state: newState, blockId: 5 }`。新状态中的 `[50,70)` 为已分配区，`[70,75)` 为空闲区。精确匹配时整块转为已分配区。

失败时返回 `{ ok: false, state, reason }`，原布局和编号均保持原样。案例中的每次申请使用各自唯一的正整数编号，主序列和变体分别从头运行。两种策略的单次操作都按组内 `alloc` 合约拒绝非法编号和当前已占用的编号。案例执行器另行检查同一条序列中未重复使用申请编号。

| 组内 `reason` | 实验诊断 `diagnosis` | 条件 |
| --- | --- | --- |
| `bad_size` | `INVALID_REQUEST` | 申请量小于等于 0、非整数或超过总容量 |
| `duplicate_id` | `INVALID_REQUEST` | 编号缺失、非正整数 |
| `duplicate_id` | `DUPLICATE_ID` | 合法编号当前已被占用 |
| `no_fit` | `INSUFFICIENT_MEMORY` | 合法申请，空闲总量小于申请量 |
| `no_fit` | `EXTERNAL_FRAGMENTATION` | 合法申请，空闲总量足够但最大连续空闲块小于申请量 |
| `bad_id` | 空 | 释放了不存在的已分配编号 |

## 小组合并后复核

1. 正式调用链为 `alloc(state, size, id, 'best')` → `pickCandidate(..., 'best')` → `pickBestFit(blocks, request)`。本分支测试已覆盖正式策略分派。
2. 使用成员一的申请、First Fit 和不变量检查，以及成员三的释放和指标，与本分支的 JSON 轨迹逐步比对。应用层可按申请前的 `freeTotal` 与 `maxFreeBlock` 细化 `no_fit`，保留组内 `reason` 字段。
3. 小组执行器接收单条 `ops`。C3 主序列可直接传入。回放 C3 的附加变体时，将 `variants[].ops` 和原 `size` 组成一个独立案例，从完整空闲状态重新执行。
4. 轨迹沿用组内 `step`、`op`、`id`、`size`、`ok`、`reason`、`blockId`、`blocks` 和 `metrics`。独立实验还提供申请前的 `before`、选中空闲区 `selected`、实际分配区 `allocated` 和 `diagnosis`。操作后区间由 `blocks` 给出。

组内 [规范](../spec.md) 将超容量申请的失败码列为待定项，当前独立实验采用正文的 `bad_size`。合并时以成员一定稿为准。
