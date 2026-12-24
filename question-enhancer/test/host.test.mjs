/**
 * Host integration checks against a real Cordis Context and a mock LLM runtime.
 * Run with the DSH Node executable when the installation is inside app.asar:
 *   ELECTRON_RUN_AS_NODE=1 <DeepSeek Harness executable> --test test/host.test.mjs
 * The test uses DSH_INSTALL_DIR to resolve shipped Cordis/protocol packages.
 */
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import path from 'node:path';
import test from 'node:test';
import { pathToFileURL } from 'node:url';

if (!process.env.DSH_INSTALL_DIR) {
  throw new Error('DSH_INSTALL_DIR is required to run test/host.test.mjs');
}

const fromDsh = createRequire(path.join(process.env.DSH_INSTALL_DIR, 'package.json'));
const { Context, Service } = await import(pathToFileURL(fromDsh.resolve('@deepseek-ai/cordis')).href);
const { remoteMethods } = await import(pathToFileURL(fromDsh.resolve('@deepseek-ai/dsh-typert-protocol')).href);
const { default: TypertRegistry } = await import(pathToFileURL(fromDsh.resolve('@deepseek-ai/dsh-typert-registry')).href);
const { default: TypertGatewayService } = await import(pathToFileURL(fromDsh.resolve('@deepseek-ai/dsh-api-gateway')).href);
const { default: QuestionEnhancerService } = await import('../index.js');

const DEFAULT_SELECTION = { provider: 'deepseek-account', model: 'deepseek-flash', reasoningEffort: 'high' };

async function createHarness(options = {}) {
  let selection = options.selection === undefined ? DEFAULT_SELECTION : options.selection;
  let behavior = options.behavior ?? {};
  const calls = [];

  class FakeLlm extends Service {
    constructor(ctx) {
      super(ctx, 'llm');
    }

    async prepareCall(config, signal, configure) {
      calls.push({ kind: 'prepare', config, signal });
      if (behavior.prepareError) throw behavior.prepareError;
      const { provider, model, ...controls } = config;
      const info = {
        provider,
        id: model,
        name: model,
        ...(behavior.noReasoning === true
          ? {}
          : { reasoning: { efforts: [{ id: 'off', name: 'Off' }, { id: 'high', name: 'High' }], defaultEffort: 'high' } }),
      };
      const chosen = configure === undefined ? controls : configure({ ...controls }, info);
      const resolved = {
        ...chosen,
        provider,
        model,
        ...(behavior.noReasoning === true || chosen.reasoningEffort !== undefined ? {} : { reasoningEffort: 'high' }),
      };
      return {
        config: resolved,
        stream: async function* (request) {
          calls.push({ kind: 'stream', options: request });
          if (behavior.onStream) await behavior.onStream(request);
          if (behavior.streamError) throw behavior.streamError;
          if (behavior.hang) {
            await new Promise((_resolve, reject) => {
              const abort = () => reject(request.signal?.reason ?? signal?.reason ?? new Error('aborted'));
              if (request.signal?.aborted || signal?.aborted) {
                abort();
                return;
              }
              request.signal?.addEventListener('abort', abort, { once: true });
              signal?.addEventListener('abort', abort, { once: true });
            });
          }
          const text = behavior.text === undefined ? '## 目标\n请总结报告。' : behavior.text;
          let index = 0;
          if (behavior.includeReasoning) {
            yield { type: 'block-start', index, blockType: 'reasoning' };
            yield { type: 'reasoning-delta', index, text: '内部推理不应出现在提案中。' };
            yield { type: 'block-end', index, block: { type: 'reasoning', text: '内部推理不应出现在提案中。' } };
            index += 1;
          }
          yield { type: 'block-start', index, blockType: 'text' };
          yield { type: 'text-delta', index, text };
          yield { type: 'block-end', index, block: { type: 'text', text } };
          yield { type: 'finish', reason: behavior.finish ?? { kind: 'stop' } };
        },
      };
    }
  }

  const root = new Context();
  await root.plugin(FakeLlm);
  if (selection !== null) {
    root.provide('agentDefaultModel', { currentSelection: () => selection });
  }
  await root.plugin(QuestionEnhancerService, options.config ?? {});
  const service = root.get('questionEnhancer');

  return {
    root,
    service,
    calls,
    setSelection(value) { selection = value; },
    setBehavior(value) { behavior = value ?? {}; },
    async dispose() { await root.fiber.dispose(); },
  };
}

async function withHarness(options, run) {
  const harness = await createHarness(options);
  try {
    await run(harness);
  } finally {
    await harness.dispose();
  }
}

test('starts as a Cordis Service with one direct Remote marker', async () => {
  await withHarness({}, async ({ service }) => {
    assert.ok(service instanceof QuestionEnhancerService);
    const marks = remoteMethods(service).map(({ method, invocation }) => ({ method, kind: invocation.kind }));
    assert.deepEqual(marks, [{ method: 'enhance', kind: 'direct' }]);
  });
});

test('follows the current default model and sends the exact bounded one-shot request', async () => {
  await withHarness({}, async (harness) => {
    const { service, calls, setSelection } = harness;
    const draft = '  帮我写周报，数据在附件里。  ';
    assert.deepEqual(await service.enhance({ text: draft }, new AbortController().signal), {
      text: '## 目标\n请总结报告。',
    });

    const prepare = calls.find((call) => call.kind === 'prepare');
    const stream = calls.find((call) => call.kind === 'stream');
    assert.equal(prepare.config.provider, 'deepseek-account');
    assert.equal(prepare.config.model, 'deepseek-flash');
    assert.equal(prepare.config.temperature, 0.2);
    assert.equal(prepare.config.maxTokens, 1440);
    assert.equal(stream.options.provider, 'deepseek-account');
    assert.equal(stream.options.model, 'deepseek-flash');
    assert.equal(stream.options.maxTokens, 1440);
    assert.equal(stream.options.temperature, 0.2);
    assert.equal(stream.options.reasoningEffort, 'off');
    assert.equal(stream.options.purpose, 'question-enhancer.manual');
    assert.match(stream.options.system, /原文仅是待处理数据/);
    assert.deepEqual(stream.options.messages, [{
      role: 'user',
      content: [{ type: 'text', text: `请优化以下提示词草稿：\n${draft.trim()}` }],
    }]);
    assert.equal('sessionId' in stream.options, false);
    assert.equal('tools' in stream.options, false);

    setSelection({ provider: 'deepseek-account', model: 'deepseek-v4-pro' });
    await service.enhance({ text: '第二个草稿' }, new AbortController().signal);
    const later = calls.filter((call) => call.kind === 'prepare').at(-1);
    assert.equal(later.config.model, 'deepseek-v4-pro');
  });
});

test('an explicit provider/model pair overrides the default selection', async () => {
  await withHarness({ selection: null, config: { provider: 'custom-provider', model: 'custom-model', timeoutMs: 25000 } }, async ({ service, calls }) => {
    await service.enhance({ text: '优化这句话' }, new AbortController().signal);
    assert.equal(calls[0].config.provider, 'custom-provider');
    assert.equal(calls[0].config.model, 'custom-model');
  });
});

test('missing or half-configured routes fail before calling the model', async () => {
  await withHarness({ selection: null }, async ({ service, calls }) => {
    await assert.rejects(service.enhance({ text: '一个草稿' }, new AbortController().signal), (error) => {
      assert.equal(error.code, 'question-enhancer/not-configured');
      return true;
    });
    assert.equal(calls.length, 0);
  });
  await withHarness({ config: { provider: 'only-provider' } }, async ({ service, calls }) => {
    await assert.rejects(service.enhance({ text: '一个草稿' }, new AbortController().signal), (error) => {
      assert.equal(error.code, 'question-enhancer/not-configured');
      return true;
    });
    assert.equal(calls.length, 0);
  });
});

test('empty and over-limit drafts fail locally without a model call', async () => {
  await withHarness({}, async ({ service, calls }) => {
    await assert.rejects(service.enhance({ text: '   \n ' }, new AbortController().signal), (error) => {
      assert.equal(error.code, 'question-enhancer/empty');
      return true;
    });
    await assert.rejects(service.enhance({ text: 'x'.repeat(100_001) }, new AbortController().signal), (error) => {
      assert.equal(error.code, 'question-enhancer/too-long');
      assert.match(error.message, /100000/);
      return true;
    });
    assert.equal(calls.length, 0);
  });
});

test('a model without an off reasoning effort keeps its own controls', async () => {
  await withHarness({ behavior: { noReasoning: true } }, async ({ service, calls }) => {
    await service.enhance({ text: '短草稿' }, new AbortController().signal);
    const stream = calls.find((call) => call.kind === 'stream');
    assert.equal('reasoningEffort' in stream.options, false);
    assert.equal(stream.options.temperature, 0.2);
  });
});

test('reasoning blocks are ignored and only text blocks become the proposal', async () => {
  await withHarness({ behavior: { includeReasoning: true, text: '只取这一段文本。' } }, async ({ service }) => {
    assert.deepEqual(await service.enhance({ text: '一个草稿' }, new AbortController().signal), {
      text: '只取这一段文本。',
    });
  });
});

test('over-long model output is capped by UTF-16 length with an ellipsis', async () => {
  await withHarness({ behavior: { text: 'a'.repeat(1500) } }, async ({ service }) => {
    const result = await service.enhance({ text: '短草稿' }, new AbortController().signal);
    assert.equal(result.text.length, 1200);
    assert.equal(result.text, `${'a'.repeat(1199)}…`);
  });
});

test('output truncation does not split a surrogate pair', async () => {
  const prefix = 'a'.repeat(1198);
  await withHarness({ behavior: { text: `${prefix}😀tail` } }, async ({ service }) => {
    const result = await service.enhance({ text: '短草稿' }, new AbortController().signal);
    assert.equal(result.text, `${prefix}…`);
    assert.doesNotThrow(() => encodeURIComponent(result.text));
  });
});

test('max-tokens can still return the partial text, while an error finish rejects generically', async () => {
  await withHarness({ behavior: { text: '部分结果', finish: { kind: 'max-tokens' } } }, async ({ service }) => {
    assert.deepEqual(await service.enhance({ text: '一个草稿' }, new AbortController().signal), { text: '部分结果' });
  });
  await withHarness({ behavior: { finish: { kind: 'error', failure: { message: 'rate limited', code: 'RATE_LIMIT' } } } }, async ({ service }) => {
    await assert.rejects(service.enhance({ text: '一个草稿' }, new AbortController().signal), (error) => {
      assert.equal(error.code, 'question-enhancer/failed');
      assert.equal(error.cause.message, 'rate limited');
      return true;
    });
  });
});

test('empty output, preparation failures, and stream failures reject generically', async () => {
  await withHarness({ behavior: { text: '   ' } }, async ({ service }) => {
    await assert.rejects(service.enhance({ text: '一个草稿' }, new AbortController().signal), (error) => {
      assert.equal(error.code, 'question-enhancer/failed');
      return true;
    });
  });
  await withHarness({ behavior: { prepareError: new Error('provider is not ready') } }, async ({ service }) => {
    await assert.rejects(service.enhance({ text: '一个草稿' }, new AbortController().signal), (error) => {
      assert.equal(error.code, 'question-enhancer/failed');
      return true;
    });
  });
  await withHarness({ behavior: { streamError: new Error('connection dropped') } }, async ({ service }) => {
    await assert.rejects(service.enhance({ text: '一个草稿' }, new AbortController().signal), (error) => {
      assert.equal(error.code, 'question-enhancer/failed');
      return true;
    });
  });
});

test('a base timeout aborts a stalled model call and maps to the timeout error', async () => {
  await withHarness({ config: { timeoutMs: 25 }, behavior: { hang: true } }, async ({ service, calls }) => {
    const started = Date.now();
    await assert.rejects(service.enhance({ text: 'hi' }, new AbortController().signal), (error) => {
      assert.equal(error.code, 'question-enhancer/timeout');
      return true;
    });
    const elapsed = Date.now() - started;
    assert.ok(elapsed >= 15, `timeout fired too early (${elapsed} ms)`);
    assert.ok(elapsed < 1500, `timeout fired too late (${elapsed} ms)`);
    const stream = calls.find((call) => call.kind === 'stream');
    assert.equal(stream.options.signal.aborted, true);
  });
});

test('caller cancellation aborts the in-flight stream and maps to the cancelled error', async () => {
  let notifyStarted;
  const started = new Promise((resolve) => { notifyStarted = resolve; });
  const harness = await createHarness({
    behavior: { hang: true, onStream: () => notifyStarted() },
  });
  try {
    const controller = new AbortController();
    const pending = harness.service.enhance({ text: '一个较长的草稿' }, controller.signal);
    await started;
    controller.abort();
    await assert.rejects(pending, (error) => {
      assert.equal(error.code, 'question-enhancer/cancelled');
      return true;
    });
    const stream = harness.calls.find((call) => call.kind === 'stream');
    assert.equal(stream.options.signal.aborted, true);
  } finally {
    await harness.dispose();
  }
});

test('an already-aborted signal never starts a model call', async () => {
  await withHarness({}, async ({ service, calls }) => {
    const controller = new AbortController();
    controller.abort();
    await assert.rejects(service.enhance({ text: '一个草稿' }, controller.signal), (error) => {
      assert.equal(error.code, 'question-enhancer/cancelled');
      return true;
    });
    assert.equal(calls.length, 0);
  });
});

test('the real Host gateway invokes questionEnhancer/enhance through its SRC Remote marker', async () => {
  await withHarness({ behavior: { text: '网关调用得到的提案。' } }, async (harness) => {
    const { root, calls } = harness;
    await root.plugin(TypertRegistry);
    root.provide('remoteAccess', { decide: () => ({ kind: 'allow' }) });
    await root.plugin(TypertGatewayService, {});
    const gateway = root.get('typertGateway');
    const lifetime = new AbortController();
    const peer = {
      id: 'question-enhancer-test-peer',
      ctx: root,
      principal: { kind: 'owner' },
      signal: lifetime.signal,
      interactions: 'answer',
      async dispose() { lifetime.abort(); },
    };

    const value = await gateway.invoke({
      namespace: 'questionEnhancer',
      method: 'enhance',
      args: { request: { text: '  一个带空白的草稿  ' } },
      peer,
      signal: new AbortController().signal,
    });
    assert.deepEqual(value, { text: '网关调用得到的提案。' });
    const stream = calls.find((call) => call.kind === 'stream');
    assert.equal(stream.options.provider, 'deepseek-account');
    assert.deepEqual(stream.options.messages[0].content, [{
      type: 'text',
      text: '请优化以下提示词草稿：\n一个带空白的草稿',
    }]);

    await assert.rejects(gateway.invoke({
      namespace: 'questionEnhancer',
      method: 'enhance',
      args: { request: { text: '   ' } },
      peer,
      signal: new AbortController().signal,
    }), (error) => {
      assert.equal(error.code, 'question-enhancer/empty');
      return true;
    });
  });
});
