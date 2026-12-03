/**
 * 不变量检查器测试（负责人：成员一 田小川）
 * 规范：docs/spec.md 第 6 节
 *
 * 四个坏状态必须各自只破坏一条规则，否则测不出检查器到底能不能定位。
 * 每个用例同时断言 rule 与 at：只断言 ok=false 说明不了报得对不对。
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { createState, checkInvariants } from '../src/core/model.js';

const st = (size, blocks) => ({ size, blocks });
const used = (id, start, size) => ({ id, start, size, state: 'used' });
const free = (start, size) => ({ id: null, start, size, state: 'free' });

/** 断言 violations 里存在某条规则的某处报告 */
const has = (report, rule, at) => report.violations.some((v) => v.rule === rule && v.at === at);

test('正例：初始整块空闲无违规', () => {
  const r = checkInvariants(createState(64));
  assert.equal(r.ok, true, JSON.stringify(r.violations));
  assert.deepEqual(r.violations, []);
});

test('正例：切分与分配后的合法状态无违规', () => {
  const r = checkInvariants(st(64, [used(1, 0, 8), free(8, 24), used(2, 32, 12), free(44, 20)]));
  assert.equal(r.ok, true, JSON.stringify(r.violations));
});

test('坏状态一：两块重叠 → I1', () => {
  const r = checkInvariants(st(40, [used(1, 0, 20), used(2, 10, 30)]));
  assert.equal(r.ok, false);
  assert.ok(has(r, 'I1', 10), `预期 I1@10，实际 ${JSON.stringify(r.violations)}`);
});

test('坏状态二：块之间有缝隙 → I1', () => {
  const r = checkInvariants(st(20, [free(0, 10), used(1, 12, 8)]));
  assert.equal(r.ok, false);
  assert.ok(has(r, 'I1', 10), `预期 I1@10，实际 ${JSON.stringify(r.violations)}`);
});

test('坏状态三：块长之和 ≠ 容量 → I2', () => {
  const r = checkInvariants(st(64, [free(0, 32)]));
  assert.equal(r.ok, false);
  assert.ok(has(r, 'I2', 32), `预期 I2@32，实际 ${JSON.stringify(r.violations)}`);
  assert.ok(r.violations.some((v) => v.rule === 'I2' && v.detail.includes('32')));
});

test('坏状态四：相邻空闲块未合并 → I3', () => {
  const r = checkInvariants(st(40, [free(0, 10), free(10, 20), used(1, 30, 10)]));
  assert.equal(r.ok, false);
  assert.ok(has(r, 'I3', 10), `预期 I3@10，实际 ${JSON.stringify(r.violations)}`);
});

test('坏状态五：id 重复 → I4', () => {
  const r = checkInvariants(st(20, [used(1, 0, 10), used(1, 10, 10)]));
  assert.equal(r.ok, false);
  assert.ok(has(r, 'I4', 10), `预期 I4@10，实际 ${JSON.stringify(r.violations)}`);
});

test('坏状态六：空闲块的 id 不是 null → I4', () => {
  const r = checkInvariants(st(20, [free(0, 20)].map((b) => ({ ...b, id: 7 }))));
  assert.equal(r.ok, false);
  assert.ok(r.violations.some((v) => v.rule === 'I4' && v.at === 0));
});

test('空块数组也算违规（不能静默通过）', () => {
  const r = checkInvariants(st(64, []));
  assert.equal(r.ok, false);
  assert.ok(r.violations.some((v) => v.rule === 'I1'));
});
