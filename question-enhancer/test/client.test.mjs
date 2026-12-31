import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const source = await readFile(new URL('../client.js', import.meta.url), 'utf8');

function loadClientPlugin() {
  let registration;
  const fakeWindow = {
    __ModuleLoader__: {
      load(record) { registration = record; },
    },
  };
  // Evaluating the real bundle wrapper checks its loader contract without a browser.
  new Function('window', source)(fakeWindow);
  assert.ok(registration, 'the bundle must register a module factory');
  assert.equal(registration.id, '@local/dsh-question-enhancer');
  const React = {
    Fragment: Symbol('Fragment'),
    createElement: () => null,
    useCallback: (fn) => fn,
    useEffect: () => {},
    useRef: (value) => ({ current: value }),
    useState: (value) => [value, () => {}],
    useSyncExternalStore: () => null,
  };
  const reactDom = { createPortal: () => null };
  const plugin = registration.factory((id) => {
    if (id === 'react') return React;
    if (id === 'react-dom') return reactDom;
    throw new Error(`unexpected Client runtime require: ${id}`);
  });
  return plugin;
}

async function mountWithRemote(remoteEnhance) {
  const plugin = loadClientPlugin();
  const effects = [];
  const slots = [];
  const namespace = remoteEnhance === undefined ? undefined : { enhance: remoteEnhance };
  const ctx = {
    get(name) {
      if (name === 'remote.questionEnhancer') {
        throw new Error('legacy dotted Remote service key must not be used');
      }
      return name === 'remote:questionEnhancer' ? namespace : undefined;
    },
    effect(callback, label) {
      const result = callback();
      effects.push({ label, result });
      return () => {};
    },
    locale: {
      register() { return () => {}; },
    },
    remote: {
      async $mount() { return async () => {}; },
      get questionEnhancer() {
        // A dynamic namespace is not in this plugin's static `inject` list;
        // Cordis rejects direct property reads. The store must use ctx.get().
        throw new Error('cannot get property "remote:questionEnhancer" without inject');
      },
    },
    slots: {
      register(options, component) {
        slots.push({ options, component });
        return () => {};
      },
      inject(_key, callback) { return callback(); },
    },
  };
  await plugin.apply(ctx);
  const store = slots[0].options.inject('session-a').store;
  return {
    store,
    slots,
    async dispose() {
      for (const { result } of effects.reverse()) {
        if (typeof result === 'function') await result();
      }
    },
  };
}

function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

const tick = () => new Promise((resolve) => setImmediate(resolve));

test('the client bundle registers the expected DSH plugin interface without importing Harness packages', () => {
  const plugin = loadClientPlugin();
  assert.deepEqual(plugin.inject, ['slots', 'remote', 'locale']);
  assert.equal(typeof plugin.apply, 'function');
  assert.doesNotMatch(source, /require\(['"]@deepseek-ai\//);
  assert.doesNotMatch(source, /from ['"]@deepseek-ai\//);
});

test('apply mounts one strict codec Remote contribution and both composer slots', async () => {
  const plugin = loadClientPlugin();
  const effects = [];
  const mounts = [];
  const dictionaries = [];
  const slots = [];
  const ctx = {
    effect(callback, label) {
      const result = callback();
      effects.push({ label, result });
      return () => {};
    },
    locale: {
      register(namespace, dicts) {
        dictionaries.push({ namespace, dicts });
        return () => {};
      },
    },
    remote: {
      async $mount(contribution) {
        mounts.push(contribution);
        return async () => {};
      },
    },
    slots: {
      register(options, component) {
        slots.push({ options, component });
        return () => {};
      },
      inject(key, callback) { return callback(); },
    },
  };

  await plugin.apply(ctx);

  assert.equal(mounts.length, 1);
  const contribution = mounts[0];
  assert.equal(contribution.package, '@local/dsh-question-enhancer');
  assert.equal(contribution.descriptors.length, 1);
  const descriptor = contribution.descriptors[0];
  assert.equal(descriptor.service, 'questionEnhancer');
  assert.equal(descriptor.namespace, 'questionEnhancer');
  assert.equal(descriptor.method, 'enhance');
  assert.deepEqual(descriptor.invocation, { kind: 'direct' });
  assert.deepEqual(descriptor.cancellation, { parameter: 'signal' });
  assert.equal(descriptor.parameters.length, 1);
  assert.equal(descriptor.parameters[0].name, 'request');
  assert.equal(descriptor.parameters[0].wire, 'request');
  assert.equal(descriptor.parameters[0].source, 'json');
  const inputCodec = descriptor.parameters[0].codec;
  assert.equal(inputCodec.mode, 'strict');
  assert.equal(typeof inputCodec.create, 'function');
  const parser = inputCodec.create();
  assert.deepEqual(parser.parse({ text: '草稿' }), { text: '草稿' });
  assert.throws(() => parser.parse({ text: 1 }), TypeError);
  assert.throws(() => parser.parse(null), TypeError);
  assert.equal(descriptor.result.mode, 'src-json');

  assert.equal(dictionaries.length, 1);
  const { namespace, dicts } = dictionaries[0];
  assert.equal(namespace, 'questionEnhancer');
  assert.ok(dicts.zh && dicts.en, 'both baseline locales must be registered');
  assert.deepEqual(Object.keys(dicts.zh).sort(), Object.keys(dicts.en).sort());
  assert.equal(dicts.zh['action.enhance'], '增强');
  assert.equal(dicts.en['action.enhance'], 'Enhance');
  assert.equal(dicts.zh['action.fulltext'], '全文');
  assert.equal(dicts.en['action.fulltext'], 'Full text');
  assert.equal(dicts.zh['action.expand'], '展开');
  assert.equal(dicts.zh['action.collapse'], '收起');
  assert.equal(dicts.en['action.expand'], 'Expand');
  assert.equal(dicts.en['action.collapse'], 'Collapse');
  assert.equal(dicts.en['action.use'], 'Use');
  assert.equal(dicts.en['action.discard'], 'Discard');
  assert.equal(dicts.en['action.cancel'], 'Cancel');
  assert.equal(dicts.zh['dialog.copySuccess'], '已复制。');
  assert.match(dicts.en['error.tooLong'], /100,000/);

  assert.equal(slots.length, 2);
  const [toolbar, dock] = slots;
  assert.equal(toolbar.options.name, 'conversation.input.left');
  assert.equal(toolbar.options.id, 'question-enhancer-toolbar');
  assert.equal(toolbar.options.order, 10);
  assert.equal(toolbar.options.locale, 'questionEnhancer');
  assert.equal(typeof toolbar.component, 'function');
  const toolbarInjected = toolbar.options.inject('session-a');
  assert.equal(typeof toolbarInjected.store.enhance, 'function');
  assert.equal(typeof toolbarInjected.store.cancel, 'function');
  assert.equal(typeof toolbarInjected.store.discard, 'function');
  assert.equal(typeof toolbarInjected.store.accept, 'function');
  assert.equal(toolbar.options.inject('session-a').store, toolbarInjected.store);

  assert.equal(dock.options.name, 'conversation.input.dock');
  assert.equal(dock.options.id, 'question-enhancer');
  assert.equal(dock.options.order, -10);
  assert.equal(dock.options.locale, 'questionEnhancer');
  assert.equal(typeof dock.component, 'function');
  assert.equal(dock.options.inject('session-a').store, toolbarInjected.store);

  // Per-session entries are independent and stable for useSyncExternalStore.
  const store = toolbarInjected.store;
  const first = store.entry('session-a');
  const second = store.entry('session-b');
  assert.notEqual(first, second);
  assert.equal(first.subscribe, first.subscribe);
  assert.equal(first.getSnapshot(), first.getSnapshot());
  assert.deepEqual(first.getSnapshot(), { phase: 'idle', proposal: '', errorCode: '', sourceDraft: '' });
  assert.equal(first.getSnapshot().phase, 'idle');

  for (const { result } of effects.reverse()) {
    if (typeof result === 'function') await result();
  }
});

test('all CSS color tokens come from the live Theme inspect allowlist', () => {
  const allowed = new Set([
    '--dsw-alias-bg-base',
    '--dsw-alias-bg-layer-1',
    '--dsw-alias-bg-layer-2',
    '--dsw-alias-bg-overlay',
    '--dsw-alias-border-l1',
    '--dsw-alias-border-l2',
    '--dsw-alias-brand-primary',
    '--dsw-alias-label-primary',
    '--dsw-alias-label-secondary',
    '--dsw-alias-state-error-primary',
    '--dsw-alias-state-idle-primary',
    '--dsw-alias-state-success-primary',
    '--dsw-alias-state-warn-primary',
    '--dsw-specific-sidebar-fill',
  ]);
  const tokens = [...source.matchAll(/var\((--dsw-[a-z0-9-]+)/g)].map((match) => match[1]);
  assert.ok(tokens.length > 0);
  for (const token of tokens) assert.ok(allowed.has(token), `unexpected theme token: ${token}`);
  assert.doesNotMatch(source, /#[0-9a-fA-F]{3,8}\b/);
});

test('the dock card follows the host composer width instead of a fixed cap', () => {
  const dockRule = source.match(/\.dsh-qe-dock\{([^}]*)\}/)?.[1];
  const cardRule = source.match(/\.dsh-qe-card\{([^}]*)\}/)?.[1];
  assert.ok(dockRule, 'dock rule must exist');
  assert.ok(cardRule, 'card rule must exist');
  assert.match(dockRule, /padding:0 var\(--dsh-composer-side-clearance\)/);
  assert.match(cardRule, /width:100%/);
  assert.match(cardRule, /max-width:var\(--dsh-composer-card-max-width\)/);
  assert.doesNotMatch(cardRule, /640px/);
});

test('long proposals expose an accessible inline expand/collapse preview', () => {
  const expandedRule = source.match(/\.dsh-qe-previewExpanded\{([^}]*)\}/)?.[1];
  assert.ok(expandedRule, 'expanded preview rule must exist');
  assert.match(expandedRule, /display:block/);
  assert.match(expandedRule, /max-height:min\(50dvh,480px\)/);
  assert.match(expandedRule, /overflow-y:auto/);
  assert.match(source, /scrollHeight > preview\.clientHeight \+ 1/);
  assert.match(source, /new ResizeObserver\(measure\)/);
  assert.match(source, /'aria-expanded': preview\.expanded \? 'true' : 'false'/);
  assert.match(source, /'aria-controls': previewId/);
  assert.match(source, /preview\.expanded \? t\('action\.collapse'\) : t\('action\.expand'\)/);
  assert.match(source, /tabIndex: preview\.expanded \? 0 : undefined/);
});

test('store resolves the mounted Remote namespace through ctx.get and moves through progress/review/accept', async () => {
  const calls = [];
  const pending = [];
  const harness = await mountWithRemote((request, signal) => {
    calls.push({ request, signal });
    const entry = deferred();
    pending.push(entry);
    return entry.promise;
  });
  try {
    const { store } = harness;
    const entry = store.entry('session-a');
    const other = store.entry('session-b');
    const phases = [];
    entry.subscribe(() => phases.push(entry.getSnapshot().phase));

    store.enhance('session-a', '  第一版草稿  ');
    assert.deepEqual(entry.getSnapshot(), { phase: 'enhancing', proposal: '', errorCode: '', sourceDraft: '第一版草稿' });
    assert.deepEqual(other.getSnapshot(), { phase: 'idle', proposal: '', errorCode: '', sourceDraft: '' });
    assert.equal(calls.length, 1);
    assert.deepEqual(calls[0].request, { text: '第一版草稿' });
    assert.equal(calls[0].signal.aborted, false);

    pending[0].resolve({ ok: true, value: { text: '增强后的第一版' } });
    await tick();
    assert.deepEqual(entry.getSnapshot(), { phase: 'review', proposal: '增强后的第一版', errorCode: '', sourceDraft: '第一版草稿' });
    assert.deepEqual(entry.getSnapshot(), { phase: 'review', proposal: '增强后的第一版', errorCode: '', sourceDraft: '第一版草稿' });
    assert.equal(other.getSnapshot().phase, 'idle');

    store.accept('session-a');
    assert.deepEqual(entry.getSnapshot(), { phase: 'idle', proposal: '', errorCode: '', sourceDraft: '' });
    assert.deepEqual(phases, ['enhancing', 'review', 'idle']);
    assert.equal(calls[0].signal.aborted, false);

    // A new request while another proposal is visible replaces that proposal.
    store.enhance('session-a', '第二版草稿');
    pending[1].resolve({ ok: true, value: { text: '增强后的第二版' } });
    await tick();
    assert.equal(entry.getSnapshot().phase, 'review');
    store.enhance('session-a', '第三版草稿');
    assert.deepEqual(entry.getSnapshot(), { phase: 'enhancing', proposal: '', errorCode: '', sourceDraft: '第三版草稿' });
    pending[2].resolve({ ok: true, value: { text: '增强后的第三版' } });
    await tick();
    assert.equal(entry.getSnapshot().proposal, '增强后的第三版');
    store.discard('session-a');
    assert.deepEqual(entry.getSnapshot(), { phase: 'idle', proposal: '', errorCode: '', sourceDraft: '' });
    assert.equal(calls[2].signal.aborted, false);
  } finally {
    await harness.dispose();
  }
});

test('store cancellation aborts the Remote call and ignores its late result', async () => {
  const pending = [];
  const harness = await mountWithRemote((_request, signal) => {
    const entry = deferred();
    entry.signal = signal;
    pending.push(entry);
    return entry.promise;
  });
  try {
    const { store } = harness;
    const entry = store.entry('session-a');
    store.enhance('session-a', '一个需要增强的草稿');
    const active = pending[0];
    assert.equal(entry.getSnapshot().phase, 'enhancing');
    assert.equal(active.signal.aborted, false);
    store.cancel('session-a');
    assert.equal(active.signal.aborted, true);
    assert.deepEqual(entry.getSnapshot(), { phase: 'idle', proposal: '', errorCode: '', sourceDraft: '' });
    active.resolve({ ok: true, value: { text: '迟到的结果' } });
    await tick();
    assert.deepEqual(entry.getSnapshot(), { phase: 'idle', proposal: '', errorCode: '', sourceDraft: '' });
    // A second cancel is a no-op.
    store.cancel('session-a');
    assert.equal(active.signal.aborted, true);
  } finally {
    await harness.dispose();
  }
});

test('store surfaces Remote failures, sync throws, and over-limit drafts without showing a proposal', async () => {
  const pending = [];
  const harness = await mountWithRemote((request) => {
    if (request.text === '同步抛出') throw new Error('no namespace');
    const entry = deferred();
    pending.push(entry);
    return entry.promise;
  });
  try {
    const { store } = harness;
    const entry = store.entry('session-a');
    store.enhance('session-a', '超长输入'.repeat(25001));
    assert.deepEqual(entry.getSnapshot(), {
      phase: 'error', proposal: '', errorCode: 'question-enhancer/too-long', sourceDraft: '',
    });
    assert.equal(pending.length, 0);
    store.discard('session-a');
    assert.equal(entry.getSnapshot().phase, 'idle');

    store.enhance('session-a', '   ');
    assert.equal(entry.getSnapshot().phase, 'idle');
    assert.equal(pending.length, 0);

    store.enhance('session-a', '会被拒绝');
    pending[0].resolve({ ok: false, error: { code: 'question-enhancer/timeout', message: '超时' } });
    await tick();
    assert.deepEqual(entry.getSnapshot(), {
      phase: 'error', proposal: '', errorCode: 'question-enhancer/timeout', sourceDraft: '',
    });

    store.enhance('session-a', '同步抛出');
    assert.deepEqual(entry.getSnapshot(), {
      phase: 'error', proposal: '', errorCode: 'question-enhancer/failed', sourceDraft: '',
    });

    store.enhance('session-a', '网络失败');
    pending[1].reject(new Error('transport closed'));
    await tick();
    assert.deepEqual(entry.getSnapshot(), {
      phase: 'error', proposal: '', errorCode: 'question-enhancer/failed', sourceDraft: '',
    });

    store.enhance('session-a', '空返回');
    pending[2].resolve({ ok: true, value: { text: '   ' } });
    await tick();
    assert.deepEqual(entry.getSnapshot(), {
      phase: 'error', proposal: '', errorCode: 'question-enhancer/failed', sourceDraft: '',
    });
  } finally {
    await harness.dispose();
  }
});

test('disposing the plugin aborts all in-flight sessions and empties the store', async () => {
  const signals = [];
  const harness = await mountWithRemote((_request, signal) => {
    signals.push(signal);
    return new Promise(() => {});
  });
  const { store } = harness;
  store.enhance('session-a', '草稿 A');
  store.enhance('session-b', '草稿 B');
  assert.equal(signals.length, 2);
  assert.equal(signals.every((signal) => !signal.aborted), true);
  await harness.dispose();
  assert.equal(signals.every((signal) => signal.aborted), true);
  assert.equal(store.entry('session-a').getSnapshot().phase, 'idle');
});
