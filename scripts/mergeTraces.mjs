#!/usr/bin/env node
/**
 * 生成三种合并案例的轨迹（负责人：成员三 张雨轩）
 * 用法：node scripts/mergeTraces.mjs
 * 输出：docs/traces/member3-results/{merge-left,merge-right,merge-both}.json
 *
 * 轨迹必须由 src/core/runner.js 产出：页面回放、手推表、报告附录同源（spec 第 8 节）。
 */
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { runCase } from '../src/core/runner.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const outDir = path.join(root, 'docs', 'traces', 'member3-results');
const cases = ['merge-left', 'merge-right', 'merge-both'];

await mkdir(outDir, { recursive: true });

for (const name of cases) {
  const caseObj = JSON.parse(await readFile(path.join(root, 'cases', `${name}.json`), 'utf8'));
  const result = runCase(caseObj, 'first');
  await writeFile(path.join(outDir, `${name}.json`), `${JSON.stringify(result, null, 2)}\n`, 'utf8');

  const merged = result.trace.at(-1).blocks
    .map((b) => `[${b.start},${b.start + b.size}) ${b.state}`)
    .join(' ');
  console.log(`${name}: ${result.trace.length - 1} 步，最终 ${merged}`);
}
