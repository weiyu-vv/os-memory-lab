# 成员二 · 最佳适应与对照实验

在仓库根目录用 Node.js 18 或以上版本运行以下命令。项目使用 JavaScript ES Modules 和 Node.js 内置测试框架，无需安装第三方依赖。

```bash
npm test
npm run experiment
npm run check
```

| 用途 | 文件 |
| --- | --- |
| 最佳适应选块 | [`src/core/bestFit.js`](../../src/core/bestFit.js) |
| 三组案例 | [C1](../../cases/C1-fragment-fail.json)、[C2](../../cases/C2-divergence.json)、[C3](../../cases/C3-order-sensitive.json) |
| 独立试验环境 | [`src/reference/`](../../src/reference/) 和 [`scripts/runExperiments.js`](../../scripts/runExperiments.js) |
| 测试 | [选块测试](../../tests/bestFit.test.js)、[对照实验测试](../../tests/member2Experiments.test.js) |
| 可复现实验结果 | [分叉表和四份原始轨迹](../traces/member2-results/divergence.md) |
| 推演与分析 | [C1 逐步推演](../traces/成员二-C1推演.md)、[实验分析](experiment_analysis.md)、[接口及集成](interface.md) |
| 个人材料 | [个人分析草稿](../04-个人/李军良.md)、[模型交互摘录](../模型交互/成员二-最佳适应.md) |

`src/reference/` 下的 First Fit、申请校验与切分、释放合并、指标和不变量检查仅供成员二在小组正式模块合并前独立运行。实验的 Best Fit 路径调用正式 `pickBestFit`。正式 `src/core/` 选块接口没有引用这些参考模块。

`npm run experiment` 会重新写入 `docs/traces/member2-results/`。`npm run check` 使用小组正式执行器做兼容性检查。当前分支上，案例格式通过，正式执行器在成员三的 `metrics` 占位函数处停止，成员一和三的核心模块合并后需要再运行小组自检。
