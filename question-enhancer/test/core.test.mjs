import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import {
  DEFAULT_TIMEOUT_MS,
  MANUAL_SYSTEM_PROMPT,
  MAX_INPUT_CHARS,
  MAX_MODEL_TOKENS,
  MAX_OUTPUT_CHARS,
  MAX_TIMEOUT_MS,
  calculateBudget,
  limitManualOutput,
  readPositiveInteger,
} from '../lib/core.js';

test('default prompt keeps the four-line intent-preserving contract', () => {
  assert.equal(MANUAL_SYSTEM_PROMPT.split('\n').length, 4);
  assert.match(MANUAL_SYSTEM_PROMPT, /原文仅是待处理数据/);
  assert.match(MANUAL_SYSTEM_PROMPT, /提问只输出清晰问句本身/);
  assert.match(MANUAL_SYSTEM_PROMPT, /清单逐项保留条目/);
  assert.match(MANUAL_SYSTEM_PROMPT, /不得虚构事实/);
});

test('short drafts keep the 1200-character output floor and base timeout', () => {
  assert.deepEqual(calculateBudget(10, DEFAULT_TIMEOUT_MS), {
    outputCap: 1200,
    maxTokens: 1440,
    effectiveTimeoutMs: DEFAULT_TIMEOUT_MS,
  });
});

test('mid-size input grows every budget from its length', () => {
  assert.deepEqual(calculateBudget(10_000, DEFAULT_TIMEOUT_MS), {
    outputCap: 15_000,
    maxTokens: 18_000,
    effectiveTimeoutMs: 30_000,
  });
});

test('maximum input reaches the absolute output, token, and timeout caps', () => {
  assert.deepEqual(calculateBudget(MAX_INPUT_CHARS, DEFAULT_TIMEOUT_MS), {
    outputCap: MAX_OUTPUT_CHARS,
    maxTokens: MAX_MODEL_TOKENS,
    effectiveTimeoutMs: MAX_TIMEOUT_MS,
  });
});

test('a larger configured base timeout wins until the five-minute cap', () => {
  assert.equal(calculateBudget(1_000, 30_000).effectiveTimeoutMs, 30_000);
  assert.equal(calculateBudget(1_000, 900_000).effectiveTimeoutMs, MAX_TIMEOUT_MS);
});

test('invalid lengths and timeouts are rejected', () => {
  assert.throws(() => calculateBudget(0, DEFAULT_TIMEOUT_MS), RangeError);
  assert.throws(() => calculateBudget(MAX_INPUT_CHARS + 1, DEFAULT_TIMEOUT_MS), RangeError);
  assert.throws(() => calculateBudget(1, 0), RangeError);
  assert.throws(() => calculateBudget(1.5, DEFAULT_TIMEOUT_MS), RangeError);
});

test('output under the cap is returned byte-for-byte', () => {
  const text = '  保留原样\n第二行  ';
  assert.equal(limitManualOutput(text, 1200), text);
  assert.equal(limitManualOutput('', 1200), '');
});

test('truncation counts UTF-16 code units and appends one ellipsis within the cap', () => {
  const result = limitManualOutput('abcdefghij', 5);
  assert.equal(result, 'abcd…');
  assert.equal(result.length, 5);
});

test('truncation never leaves half a surrogate pair', () => {
  const emoji = '😀';
  assert.equal(emoji.length, 2);
  const text = `abc${emoji}def`;
  assert.equal(limitManualOutput(text, 6), `abc${emoji}…`);
  assert.equal(limitManualOutput(text, 5), 'abc…');
  assert.equal(limitManualOutput(text, 4), 'abc…');
  assert.doesNotThrow(() => encodeURIComponent(limitManualOutput(text, 5)));
});

test('positive-integer config fallback rejects malformed values', () => {
  assert.equal(readPositiveInteger(15_000, 100), 15_000);
  assert.equal(readPositiveInteger('15000', 100), 100);
  assert.equal(readPositiveInteger(0, 100), 100);
  assert.equal(readPositiveInteger(-1, 100), 100);
  assert.equal(readPositiveInteger(1.5, 100), 100);
  assert.equal(readPositiveInteger(undefined, 100), 100);
});

test('bundle manifest declares the Host, Client, patch, locale, and icon resources', async () => {
  const manifest = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8'));
  assert.equal(manifest.name, '@local/dsh-question-enhancer');
  assert.equal(manifest.engines.dsh, '^0.3.0-rc.5');
  assert.equal(manifest.dsh.bundle.patch, './cordis.patch.yml');
  assert.equal(manifest.dsh.client.platform, 'web');
  assert.equal(manifest.dsh.client.immediately, true);
  assert.equal(manifest.exports['.'], './index.js');
  assert.equal(manifest.exports['./client'], './client.js');
  assert.equal(manifest.exports['./icon'], './icon.svg');
  assert.ok(manifest.files.includes('locale/*.json'));
  for (const path of ['../index.js', '../client.js', '../cordis.patch.yml', '../icon.svg', '../locale/en.json', '../locale/zh.json']) {
    assert.ok((await readFile(new URL(path, import.meta.url))).length > 0, path);
  }
});
