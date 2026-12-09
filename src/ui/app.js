import { advance, createEngine, createSession, parseOperations, sameLayout, strategies } from './simulation.js';

const $ = (id) => document.getElementById(id);
const panels = Object.fromEntries(strategies.map((strategy) => [strategy, $(`${strategy}-panel`)]));
const metricNames = {
  freeTotal: '空闲总量',
  maxFreeBlock: '最大空闲块',
  freeBlockCount: '空闲块数',
  usedTotal: '已分配量',
};
const mergeNames = ['无相邻空闲块', '仅左侧合并', '仅右侧合并', '双侧合并'];
const playbackInterval = 750;
const casesUrl = new URL('../../cases/', import.meta.url);
let engine;
let presets;
let session;
let cursor = 0;
let timer = null;
let dirty = false;

function element(tag, content, className) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (content !== undefined) node.textContent = content;
  return node;
}

const interval = ({ start, size }) => `[${start}, ${start + size})`;

function command({ op, id, size }) {
  if (op === 'init') return '初始状态';
  return op === 'alloc' ? `alloc ${id} ${size}` : `free ${id}`;
}

function outcome(entry, previous) {
  const { op, ok, id, size, reason, blocks, merge, diagnosis } = entry;
  if (op === 'init') return ['初始', '整段内存空闲。', 'initial'];
  if (ok && op === 'alloc') {
    const block = blocks.find((candidate) => candidate.id === id);
    return ['申请成功', `申请 #${id} 获得 ${interval(block)}。`, 'success'];
  }
  if (ok && merge) {
    const label = mergeNames[Number(merge.left) + 2 * Number(merge.right)];
    return [label, `释放 #${id}。 ${label}，空闲区为 ${interval(merge.block)}。`, 'success'];
  }
  if (ok) return ['释放成功', `释放 #${id}。`, 'success'];

  let label = '执行失败';
  let explanation = entry.detail || `内核返回 ${reason}。`;
  if (reason === 'no_fit') {
    const { freeTotal, maxFreeBlock } = previous.metrics;
    const fragmented = diagnosis === 'EXTERNAL_FRAGMENTATION';
    label = fragmented ? '外部碎片' : '空闲总量不足';
    explanation = `需连续 ${size} 单位，申请前共空闲 ${freeTotal}，最大空闲块为 ${maxFreeBlock}。`;
  } else if (reason === 'bad_size') {
    label = '申请量非法';
  } else if (reason === 'duplicate_id') {
    label = '编号已占用';
  } else if (reason === 'bad_id') {
    label = op === 'free' ? '无可释放的块' : '申请编号非法';
    if (op === 'free') explanation = `当前没有编号为 ${id} 的已分配块。`;
  }
  return [label, `${label}。 ${explanation} 内存布局保持原样。`, 'failure'];
}

function renderLayout(panel, entry, previous) {
  const track = element('div', undefined, 'memory-track');
  track.setAttribute('aria-hidden', 'true');
  const addresses = element('div', undefined, 'addresses');
  const capacity = session.scenario.size;
  addresses.append(element('span', '0', 'address-start'), element('span', capacity, 'address-end'));
  let lastLabel = 0;
  const addressSpacing = String(capacity).length > 6 ? 0.27 : 0.085;
  const addressList = panel.querySelector('ul');
  addressList.replaceChildren();
  for (const block of entry.blocks) {
    const { id, size, state } = block;
    const label = id === null ? '空闲' : `#${id}`;
    const segment = element('div', undefined, `segment ${state}`);
    const proportion = size / capacity;
    segment.style.flexBasis = `${proportion * 100}%`;
    segment.title = `${label} ${interval(block)} · ${size} 单位`;
    if (proportion >= 0.08) segment.append(element('span', proportion >= 0.15 ? `${label} · ${size}` : label));
    track.append(segment);
    const position = block.start / capacity;
    if (position - lastLabel >= addressSpacing && 1 - position >= addressSpacing) {
      const tick = element('span', block.start, 'address-tick');
      tick.style.left = `${position * 100}%`;
      addresses.append(tick);
      lastLabel = position;
    }
    const row = element('li');
    row.append(element('code', interval(block)), element('span', `${label} · ${size} 单位`));
    addressList.append(row);
  }
  panel.querySelector('.memory-view').replaceChildren(track, addresses);
  const metrics = panel.querySelector('.metrics');
  metrics.replaceChildren(...Object.entries(metricNames).map(([key, label]) => {
    const metric = element('div', undefined, 'metric');
    metric.append(element('dt', label), element('dd', entry.metrics[key]));
    return metric;
  }));
  const [, explanation, tone] = outcome(entry, previous);
  const message = panel.querySelector('.outcome');
  message.dataset.tone = entry.invariants.ok ? tone : 'failure';
  message.textContent = explanation;
  if (!entry.invariants.ok) {
    const violations = entry.invariants.violations.map(({ rule, detail }) => `${rule} ${detail}`).join('，');
    message.append(` 不变量检查失败。 ${violations}`);
  }
}

function compare(first, best) {
  const layoutStep = first.findIndex((entry, index) => !sameLayout(entry.blocks, best[index].blocks));
  const outcomeStep = first.findIndex((entry, index) => entry.ok !== best[index].ok);
  return {
    firstLayoutDifference: layoutStep < 0 ? null : layoutStep,
    firstResultDifference: outcomeStep < 0 ? null : outcomeStep,
  };
}

function renderHistory(first, best) {
  const table = $('trace');
  while (table.rows.length <= session.step) {
    const step = table.rows.length;
    const row = table.insertRow();
    const button = element('button', String(step), 'step-link');
    button.type = 'button';
    button.setAttribute('aria-label', `回到第 ${step} 步`);
    button.addEventListener('click', () => {
      stopPlayback();
      cursor = step;
      render();
    });
    row.insertCell().append(button);
    row.insertCell().textContent = command(first[step]);
    for (const trace of [first, best]) {
      const [label, explanation, tone] = outcome(trace[step], trace[step - 1]);
      const cell = row.insertCell();
      cell.textContent = label;
      cell.title = explanation;
      cell.dataset.tone = tone;
    }
  }
  for (const [step, row] of Array.from(table.rows).entries()) {
    row.classList.toggle('current', step === cursor);
    if (step === cursor) row.firstChild.firstChild.setAttribute('aria-current', 'step');
    else row.firstChild.firstChild.removeAttribute('aria-current');
  }
}

function render() {
  const total = session.scenario.ops.length;
  const atEnd = cursor === total;
  const playing = timer !== null;
  const { first: { trace: first }, best: { trace: best } } = session.strategies;
  $('step-counter').textContent = `第 ${cursor} / ${total} 步`;
  $('current-operation').textContent = cursor ? `当前操作 · ${command(first[cursor])}` : '初始状态 · 整段内存空闲';
  const runtimeError = !$('run-error').hidden;
  $('next').disabled = atEnd || dirty || playing || runtimeError;
  $('play').disabled = atEnd || dirty || runtimeError;
  $('play').textContent = playing ? '暂停' : '连续播放';
  $('reset').disabled = session.step === 0 && !dirty && !runtimeError;
  $('export').disabled = dirty;
  const mode = $('mode').value;
  $('panels').classList.toggle('single', mode !== 'compare');
  for (const [strategy, trace] of [['first', first], ['best', best]]) {
    panels[strategy].hidden = mode !== 'compare' && mode !== strategy;
    renderLayout(panels[strategy], trace[cursor], trace[cursor - 1]);
  }
  const { firstLayoutDifference, firstResultDifference } = compare(first.slice(0, cursor + 1), best.slice(0, cursor + 1));
  $('difference').classList.toggle('diverged', firstLayoutDifference !== null || firstResultDifference !== null);
  const layout = firstLayoutDifference === null ? '布局尚无分叉' : `首次布局分叉在第 ${firstLayoutDifference} 步`;
  const result = firstResultDifference === null ? '成败尚无差异' : `首次成败差异在第 ${firstResultDifference} 步`;
  $('difference').textContent = `${layout} · ${result}`;
  renderHistory(first, best);
}

function stopPlayback() {
  clearInterval(timer);
  timer = null;
}

function showError(node, error) {
  node.textContent = error.message;
  if (node.hasAttribute('hidden')) node.hidden = false;
}

function stepForward() {
  try {
    if (cursor === session.step) advance(engine, session);
    cursor = Math.min(cursor + 1, session.step);
    if (cursor === session.scenario.ops.length) stopPlayback();
  } catch (error) {
    stopPlayback();
    showError($('run-error'), error);
  }
  render();
}

function fillEditor(scenario) {
  $('capacity').value = scenario.size;
  $('operations').value = scenario.ops.map(command).join('\n');
  $('preset').value = scenario.presetKey ?? 'custom';
  $('preset-hint').textContent = presets.get(scenario.presetKey)?.hint ?? '手动编辑容量和序列，应用后开始新实验。';
}

function start(scenario) {
  stopPlayback();
  session = createSession(engine, scenario);
  cursor = 0;
  dirty = false;
  $('editor-status').textContent = '';
  $('run-error').hidden = true;
  $('trace').replaceChildren();
  render();
}

function exportTrace() {
  const { scenario: { presetKey, ...scenario }, strategies: runs } = session;
  const latest = cursor + 1;
  const first = runs.first.trace.slice(0, latest);
  const best = runs.best.trace.slice(0, latest);
  const data = {
    caseId: scenario.caseId,
    size: scenario.size,
    scenario,
    playedThrough: cursor,
    implementation: engine.sources,
    build: $('version').textContent,
    ...compare(first, best),
    first: { strategy: 'first', trace: first },
    best: { strategy: 'best', trace: best },
  };
  const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2) + '\n'], { type: 'application/json' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = `${scenario.caseId}-step-${cursor}.json`;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

async function readCase(file) {
  const response = await fetch(new URL(file, casesUrl));
  if (!response.ok) throw new Error(`无法读取 ${file}（HTTP ${response.status}）。`);
  return response.json();
}

async function initialize() {
  engine = createEngine();
  const { presets: entries } = await readCase('presets.json');
  const files = [...new Set(entries.map(({ caseId }) => caseId))];
  const cases = new Map(await Promise.all(files.map(async (id) => [id, await readCase(`${id}.json`)])));
  presets = new Map(entries.map(({ caseId, variantId, label, hint }) => {
    const { variants, ...base } = cases.get(caseId);
    const variant = variants?.find(({ id }) => id === variantId);
    if (variantId && !variant) throw new Error(`未找到预置变体 ${caseId}/${variantId}。`);
    const key = variant ? `${caseId}-${variantId}` : caseId;
    const scenario = variant
      ? { caseId: key, size: base.size, desc: variant.desc, expect: variant.expect, ops: variant.ops }
      : base;
    const option = element('option', label);
    option.value = key;
    $('preset').append(option);
    return [key, { scenario: { ...scenario, presetKey: key }, hint }];
  }));
  const custom = element('option', '自定义序列');
  custom.value = 'custom';
  $('preset').append(custom);
  const sources = engine.sources;
  const references = [['free', '释放'], ['metrics', '指标']]
    .filter(([key]) => sources[key] === 'reference').map(([, label]) => label);
  $('source').textContent = references.length
    ? `${references.join('与')}使用仓库内的参考实现，分配使用正式算法。`
    : '实验轨迹由仓库核心算法实时生成。';
  $('version').textContent = document.querySelector('meta[name="lab-build"]').content;

  const initial = presets.values().next().value.scenario;
  fillEditor(initial);
  start(initial);
  for (const id of ['preset', 'capacity', 'operations', 'apply', 'mode']) $(id).disabled = false;
  $('preset').addEventListener('change', () => {
    const preset = presets.get($('preset').value);
    if (!preset) {
      $('operations').focus();
      return;
    }
    fillEditor(preset.scenario);
    start(preset.scenario);
  });
  for (const id of ['capacity', 'operations']) {
    $(id).addEventListener('input', () => {
      stopPlayback();
      dirty = true;
      $('editor-status').textContent = '输入已修改，请应用后运行。';
      render();
    });
  }
  $('editor').addEventListener('submit', (event) => {
    event.preventDefault();
    try {
      const size = $('capacity').valueAsNumber;
      if (!Number.isSafeInteger(size) || size < 1) throw new Error('内存容量必须是正的安全整数。');
      const ops = parseOperations($('operations').value);
      const scenario = dirty || $('preset').value === 'custom' ? { caseId: 'custom', size, ops } : session.scenario;
      fillEditor(scenario);
      start(scenario);
    } catch (error) {
      showError($('editor-status'), error);
    }
  });
  $('next').addEventListener('click', stepForward);
  $('play').addEventListener('click', () => {
    if (timer === null) {
      timer = setInterval(stepForward, playbackInterval);
      stepForward();
    } else {
      stopPlayback();
      render();
    }
  });
  $('reset').addEventListener('click', () => {
    fillEditor(session.scenario);
    start(session.scenario);
  });
  $('mode').addEventListener('change', render);
  $('export').addEventListener('click', exportTrace);
}

initialize().catch((error) => showError($('startup-error'), error));
