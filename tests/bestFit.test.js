import assert from 'node:assert/strict';
import test from 'node:test';
import { pickCandidate } from '../src/core/allocator.js';
import { pickBestFit } from '../src/core/bestFit.js';

const free = (start, size) => Object.freeze({ id: null, start, size, state: 'free' });
const used = (start, size) => Object.freeze({ id: 1, start, size, state: 'used' });

test('从完整空闲区找到可用块', () => {
  assert.equal(pickBestFit([free(0, 100)], 40), 0);
});

test('正式策略分派选择最小可用块并保持原数组不变', () => {
  const blocks = Object.freeze([free(0, 40), used(40, 10), free(50, 25)]);
  assert.equal(pickCandidate(blocks, 20, 'best'), 2);
  assert.equal(pickBestFit(blocks, 25), 2);
});

test('同长候选使用低地址，包括候选输入位置颠倒时', () => {
  const blocks = Object.freeze([free(30, 20), free(0, 20)]);
  assert.equal(pickBestFit(blocks, 20), 1);
});

test('跳过已使用和不够大的区间，保留原数组下标', () => {
  assert.equal(pickBestFit([used(0, 20), free(20, 19), used(39, 1), free(40, 25)], 20), 3);
  assert.equal(pickBestFit([used(0, 20), free(20, 19)], 20), -1);
  assert.equal(pickBestFit([], 1), -1);
});

for (const size of [0, -1, 1.5, NaN, Infinity, '20']) {
  test(`非法申请大小 ${String(size)}（${typeof size}）返回 -1`, () => {
    assert.equal(pickBestFit([free(0, 100)], size), -1);
  });
}
