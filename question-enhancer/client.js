window.__ModuleLoader__.load({
  id: '@local/dsh-question-enhancer',
  factory(require) {
    const React = require('react');
    const { createPortal } = require('react-dom');
    const {
      Fragment,
      useCallback,
      useEffect,
      useRef,
      useState,
      useSyncExternalStore,
    } = React;
    const h = React.createElement;

    const NS = 'questionEnhancer';
    const REMOTE_PACKAGE = '@local/dsh-question-enhancer';
    const CLIENT_MAX_INPUT_CHARS = 100_000;

    /** Simplified Chinese copy; the key set is the dictionary source of truth. */
    const zh = {
      'group.aria': '提示词增强',
      'action.enhance': '增强',
      'action.enhancing': '增强中…',
      'action.fulltext': '全文',
      'action.expand': '展开',
      'action.collapse': '收起',
      'action.use': '使用',
      'action.discard': '放弃',
      'action.cancel': '取消',
      'action.close': '关闭',
      'action.copy': '复制',
      'action.done': '完成',
      'enhance.title': '把完整草稿发送给当前模型生成提案（消耗一次模型调用）；不会自动发送消息',
      'fulltext.title': '查看最近一次增强结果全文',
      'progress.title': '正在增强提示词',
      'progress.detail': '会把完整草稿发送给当前模型并消耗一次模型调用；完成后可审阅。',
      'progress.aria': '正在生成增强后的提示词',
      'review.title': '增强后的提示词（审阅后发送）',
      'review.hint': '使用会替换草稿，不会自动发送。',
      'review.refWarning': '使用会替换草稿，引用芯片将变为纯文本，不会自动发送。',
      'review.stale': '草稿已更改，此提案已过期，不能使用。请重新增强，或放弃后重新输入。',
      'review.announce': '已生成增强建议，等待审阅。',
      'review.expandTitle': '展开查看增强结果全文',
      'review.collapseTitle': '收起增强结果，恢复两行预览',
      'review.previewAria': '增强后的提示词预览',
      'error.title': '提示词增强未完成',
      'error.empty': '请输入要增强的提示词草稿。',
      'error.tooLong': '草稿超过 100000 字符上限，请分段增强。',
      'error.timeout': '提示词增强超时，请稍后重试。',
      'error.config': '增强模型尚未配置，请在插件配置中填写 provider 和 model。',
      'error.generic': '提示词增强失败，请稍后重试。',
      'dialog.title': '增强全文',
      'dialog.description': '查看并复制最近一次增强结果。',
      'dialog.panelAria': '增强后的提示词全文',
      'dialog.copySuccess': '已复制。',
      'dialog.copyFailed': '复制失败，请手动选择文本复制。',
    };

    /** English copy, checked complete against the Chinese key set by hand. */
    const en = {
      'group.aria': 'Prompt enhancement',
      'action.enhance': 'Enhance',
      'action.enhancing': 'Enhancing…',
      'action.fulltext': 'Full text',
      'action.expand': 'Expand',
      'action.collapse': 'Collapse',
      'action.use': 'Use',
      'action.discard': 'Discard',
      'action.cancel': 'Cancel',
      'action.close': 'Close',
      'action.copy': 'Copy',
      'action.done': 'Done',
      'enhance.title': 'Send the full draft to the current model for review (one model call); no message is sent automatically',
      'fulltext.title': 'View the full result of the latest enhancement',
      'progress.title': 'Enhancing your prompt',
      'progress.detail': 'Sends the full draft to the current model and uses one model call. You will review the result.',
      'progress.aria': 'Generating the enhanced prompt',
      'review.title': 'Enhanced prompt (review before sending)',
      'review.hint': 'Use replaces the draft; nothing is sent automatically.',
      'review.refWarning': 'Use replaces the draft; reference chips become plain text. Nothing is sent automatically.',
      'review.stale': 'The draft changed, so this proposal is out of date and cannot be used. Enhance again, or discard and keep editing.',
      'review.announce': 'Enhancement ready for review.',
      'review.expandTitle': 'Expand to read the full enhanced prompt',
      'review.collapseTitle': 'Collapse to the two-line preview',
      'review.previewAria': 'Enhanced prompt preview',
      'error.title': 'Enhancement did not finish',
      'error.empty': 'Enter a prompt draft to enhance.',
      'error.tooLong': 'The draft exceeds the 100,000-character limit. Split it into smaller parts.',
      'error.timeout': 'Prompt enhancement timed out. Please try again.',
      'error.config': 'The enhancement model is not configured. Set provider and model in the plugin configuration.',
      'error.generic': 'Prompt enhancement failed. Please try again.',
      'dialog.title': 'Full enhanced prompt',
      'dialog.description': 'View and copy the latest enhancement result.',
      'dialog.panelAria': 'Full enhanced prompt text',
      'dialog.copySuccess': 'Copied.',
      'dialog.copyFailed': 'Copy failed. Select the text and copy it manually.',
    };

    /** Colors use only live Theme tokens; layout reuses the host composer's width variables. */
    const CSS = `
.dsh-qe-toolbar{display:inline-flex;align-items:center;gap:2px;flex:none}
.dsh-qe-tool{box-sizing:border-box;display:inline-flex;align-items:center;justify-content:center;gap:5px;height:28px;padding:0 8px;border:1px solid transparent;border-radius:8px;background:transparent;color:var(--dsw-alias-label-secondary);font:inherit;font-size:13px;font-weight:500;line-height:20px;white-space:nowrap;cursor:pointer}
@media (hover:hover){.dsh-qe-tool:hover:not(:disabled){background:color-mix(in srgb,var(--dsw-alias-label-primary) 8%,transparent);color:var(--dsw-alias-label-primary)}}
.dsh-qe-tool:active:not(:disabled){background:color-mix(in srgb,var(--dsw-alias-label-primary) 12%,transparent)}
.dsh-qe-tool:focus-visible{outline:2px solid var(--dsw-alias-brand-primary);outline-offset:2px}
.dsh-qe-tool:disabled{color:var(--dsw-alias-state-idle-primary);opacity:1;cursor:default}
.dsh-qe-spinner{box-sizing:border-box;flex:none;width:14px;height:14px;border:1.5px solid currentColor;border-top-color:transparent;border-radius:50%;animation:dsh-qe-spin .8s linear infinite}
@keyframes dsh-qe-spin{to{transform:rotate(360deg)}}
.dsh-qe-dock{display:flex;justify-content:center;width:100%;box-sizing:border-box;padding:0 var(--dsh-composer-side-clearance)}
.dsh-qe-card{box-sizing:border-box;width:100%;max-width:var(--dsh-composer-card-max-width);margin:4px 0 6px;padding:12px 14px;border:1px solid var(--dsw-alias-border-l1);border-radius:12px;background:var(--dsw-alias-bg-layer-2);color:var(--dsw-alias-label-primary);box-shadow:0 1px 2px color-mix(in srgb,var(--dsw-alias-label-primary) 8%,transparent);font:inherit}
.dsh-qe-card:focus{outline:none}
.dsh-qe-card:focus-visible{outline:2px solid var(--dsw-alias-brand-primary);outline-offset:2px}
.dsh-qe-card[data-tone="error"]{border-color:color-mix(in srgb,var(--dsw-alias-state-error-primary) 45%,var(--dsw-alias-border-l1))}
.dsh-qe-card[data-stale="true"]{border-color:color-mix(in srgb,var(--dsw-alias-state-warn-primary) 48%,var(--dsw-alias-border-l1))}
.dsh-qe-cardHeader{display:flex;align-items:center;justify-content:space-between;gap:10px}
.dsh-qe-title{display:flex;align-items:center;gap:6px;min-width:0;margin:0;font:inherit;font-size:13px;font-weight:600;line-height:20px;color:var(--dsw-alias-label-primary)}
.dsh-qe-titleIcon{display:inline-flex;flex:none;align-items:center;justify-content:center;color:var(--dsw-alias-brand-primary)}
.dsh-qe-titleIconError{color:var(--dsw-alias-state-error-primary)}
.dsh-qe-preview{display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:2;overflow:hidden;margin:8px 0 10px;font-size:13px;line-height:1.6;white-space:pre-wrap;overflow-wrap:anywhere;color:var(--dsw-alias-label-primary)}
.dsh-qe-previewExpanded{display:block;max-height:min(50dvh,480px);overflow-x:hidden;overflow-y:auto;padding-right:4px;overscroll-behavior:contain;scrollbar-gutter:stable}
.dsh-qe-preview:focus-visible{outline:2px solid var(--dsw-alias-brand-primary);outline-offset:2px}
.dsh-qe-footer{display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:8px 12px}
.dsh-qe-hint{flex:1 1 220px;min-width:0;font-size:12px;line-height:18px;color:var(--dsw-alias-label-secondary)}
.dsh-qe-actions{display:flex;flex:none;flex-wrap:wrap;justify-content:flex-end;gap:8px;margin-left:auto}
.dsh-qe-hintStale{color:var(--dsw-alias-label-primary);font-weight:500}
.dsh-qe-btn{box-sizing:border-box;display:inline-flex;align-items:center;justify-content:center;gap:4px;height:32px;padding:0 12px;border:1px solid var(--dsw-alias-border-l2);border-radius:8px;background:transparent;color:var(--dsw-alias-label-primary);font:inherit;font-size:13px;line-height:20px;font-weight:500;white-space:nowrap;cursor:pointer}
.dsh-qe-btnSm{height:28px;padding:0 10px;font-size:12px;line-height:18px}
.dsh-qe-btnPrimary{border-color:var(--dsw-alias-label-primary);background:var(--dsw-alias-label-primary);color:var(--dsw-alias-bg-layer-1)}
@media (hover:hover){.dsh-qe-btn:hover:not(:disabled){background:color-mix(in srgb,var(--dsw-alias-label-primary) 8%,transparent)}.dsh-qe-btnPrimary:hover:not(:disabled){background:color-mix(in srgb,var(--dsw-alias-label-primary) 86%,var(--dsw-alias-bg-layer-1));border-color:color-mix(in srgb,var(--dsw-alias-label-primary) 86%,var(--dsw-alias-bg-layer-1))}}
.dsh-qe-btn:active:not(:disabled){background:color-mix(in srgb,var(--dsw-alias-label-primary) 13%,transparent)}
.dsh-qe-btn:focus-visible,.dsh-qe-iconBtn:focus-visible{outline:2px solid var(--dsw-alias-brand-primary);outline-offset:2px}
.dsh-qe-btn:disabled{border-color:var(--dsw-alias-border-l1);background:transparent;color:var(--dsw-alias-state-idle-primary);opacity:1;cursor:default}
.dsh-qe-btnPrimary:active:not(:disabled){background:var(--dsw-alias-label-primary)}
.dsh-qe-progress{position:relative;height:4px;margin:10px 0 8px;overflow:hidden;border-radius:999px;background:color-mix(in srgb,var(--dsw-alias-brand-primary) 16%,var(--dsw-alias-bg-layer-2))}
.dsh-qe-progressBar{position:absolute;top:0;bottom:0;left:0;width:35%;border-radius:inherit;background:var(--dsw-alias-brand-primary);animation:dsh-qe-indeterminate 1.35s ease-in-out infinite}
@keyframes dsh-qe-indeterminate{from{transform:translateX(-105%)}to{transform:translateX(300%)}}
.dsh-qe-subtle{margin:0;font-size:12px;line-height:18px;color:var(--dsw-alias-label-secondary)}
.dsh-qe-errorBody{display:flex;align-items:flex-start;gap:8px;min-width:0}
.dsh-qe-errorText{min-width:0}
.dsh-qe-errorMessage{margin:4px 0 0;font-size:13px;line-height:1.55;color:var(--dsw-alias-label-secondary);overflow-wrap:anywhere}
.dsh-qe-overlay{position:fixed;inset:0;z-index:1000;box-sizing:border-box;display:flex;align-items:center;justify-content:center;padding:24px;pointer-events:auto}
.dsh-qe-backdrop{position:absolute;inset:0;background:color-mix(in srgb,var(--dsw-alias-bg-base) 62%,transparent);backdrop-filter:blur(4px);animation:dsh-qe-fade .14s ease-out}
.dsh-qe-dialog{box-sizing:border-box;position:relative;z-index:1;display:flex;flex-direction:column;gap:12px;width:min(760px,100%);max-height:calc(100dvh - 48px);padding:22px 24px 20px;overflow:hidden;border:1px solid var(--dsw-alias-border-l1);border-radius:16px;background:var(--dsw-alias-bg-layer-2);color:var(--dsw-alias-label-primary);box-shadow:0 18px 48px color-mix(in srgb,var(--dsw-alias-label-primary) 20%,transparent);animation:dsh-qe-dialog-enter .14s ease-out}
.dsh-qe-dialog:focus{outline:none}
@keyframes dsh-qe-fade{from{opacity:0}to{opacity:1}}
@keyframes dsh-qe-dialog-enter{from{opacity:0;transform:translateY(4px)}to{opacity:1;transform:none}}
.dsh-qe-dialogHeader{display:flex;align-items:flex-start;justify-content:space-between;gap:12px}
.dsh-qe-dialogHeading{display:flex;flex-direction:column;gap:4px;min-width:0}
.dsh-qe-dialogTitle{margin:0;font:inherit;font-size:16px;line-height:24px;font-weight:600;color:var(--dsw-alias-label-primary)}
.dsh-qe-dialogDesc{margin:0;font-size:13px;line-height:20px;color:var(--dsw-alias-label-secondary)}
.dsh-qe-iconBtn{flex:none;display:inline-flex;align-items:center;justify-content:center;width:28px;height:28px;padding:0;border:0;border-radius:8px;background:transparent;color:var(--dsw-alias-label-secondary);cursor:pointer}
@media (hover:hover){.dsh-qe-iconBtn:hover{background:color-mix(in srgb,var(--dsw-alias-label-primary) 8%,transparent);color:var(--dsw-alias-label-primary)}}
.dsh-qe-fulltext{box-sizing:border-box;flex:1 1 auto;min-height:96px;max-height:min(60dvh,60vh);margin:0;padding:16px;overflow-y:scroll;overscroll-behavior:contain;scrollbar-gutter:stable;border:1px solid var(--dsw-alias-border-l1);border-radius:12px;background:var(--dsw-alias-bg-layer-1);color:var(--dsw-alias-label-primary);font:inherit;font-size:14px;line-height:1.6;white-space:pre-wrap;overflow-wrap:anywhere;outline:none;user-select:text}
.dsh-qe-fulltext:focus-visible{outline:2px solid var(--dsw-alias-brand-primary);outline-offset:1px}
.dsh-qe-status{min-height:20px;font-size:12px;line-height:20px;color:var(--dsw-alias-label-secondary)}
.dsh-qe-dialogActions{display:flex;justify-content:flex-end;gap:8px}
.dsh-qe-srOnly{position:absolute;width:1px;height:1px;padding:0;margin:-1px;overflow:hidden;clip:rect(0,0,0,0);white-space:nowrap;border:0}
@media (max-width:640px){.dsh-qe-overlay{padding:12px}.dsh-qe-dialog{max-height:calc(100dvh - 24px);padding:18px 16px 16px;border-radius:12px}.dsh-qe-fulltext{max-height:55dvh;padding:12px}.dsh-qe-card{padding:10px 12px}.dsh-qe-hint{flex-basis:100%}}
@media (pointer:coarse){.dsh-qe-tool{height:36px;padding:0 10px}.dsh-qe-btn,.dsh-qe-btnSm{height:36px;padding:0 12px;font-size:13px}.dsh-qe-iconBtn{width:36px;height:36px}.dsh-qe-fulltext{font-size:16px}}
@media (prefers-reduced-motion:reduce){.dsh-qe-spinner,.dsh-qe-progressBar,.dsh-qe-backdrop,.dsh-qe-dialog{animation:none}.dsh-qe-progressBar{width:100%;opacity:.55}}
`;

    // Lucide's pencil-sparkles outline, matching the OpenClaw enhancer's icon.
    const PENCIL_SPARKLES_PATHS = [
      'M10 3H8',
      'm15.007 5.008 3.987 3.986',
      'M20 15v4',
      'M21.174 6.813a2.82 2.82 0 0 0-3.986-3.987L3.842 16.175a2 2 0 0 0-.5.83l-1.321 4.352a.5.5 0 0 0 .623.622l4.353-1.32a2 2 0 0 0 .83-.497z',
      'M22 17h-4',
      'M4 5v4',
      'M6 7H2',
      'M9 2v2',
    ];

    function PencilSparklesIcon({ size = 15 }) {
      return h('svg', {
        width: size,
        height: size,
        viewBox: '0 0 24 24',
        fill: 'none',
        stroke: 'currentColor',
        strokeWidth: 2,
        strokeLinecap: 'round',
        strokeLinejoin: 'round',
        'aria-hidden': 'true',
        focusable: 'false',
      }, PENCIL_SPARKLES_PATHS.map((d, index) => h('path', { key: index, d })));
    }

    function CloseIcon({ size = 16 }) {
      return h('svg', {
        width: size,
        height: size,
        viewBox: '0 0 24 24',
        fill: 'none',
        stroke: 'currentColor',
        strokeWidth: 2,
        strokeLinecap: 'round',
        'aria-hidden': 'true',
        focusable: 'false',
      },
      h('path', { d: 'M18 6 6 18' }),
      h('path', { d: 'm6 6 12 12' }));
    }

    function WarningIcon({ size = 16 }) {
      return h('svg', {
        width: size,
        height: size,
        viewBox: '0 0 24 24',
        fill: 'none',
        stroke: 'currentColor',
        strokeWidth: 2,
        strokeLinecap: 'round',
        strokeLinejoin: 'round',
        'aria-hidden': 'true',
        focusable: 'false',
      },
      h('circle', { cx: 12, cy: 12, r: 9 }),
      h('path', { d: 'M12 7.5v5.25' }),
      h('path', { d: 'M12 16.5h.01' }));
    }

    function SparkIcon({ size = 15 }) {
      return h('svg', {
        width: size,
        height: size,
        viewBox: '0 0 24 24',
        fill: 'currentColor',
        'aria-hidden': 'true',
        focusable: 'false',
      }, h('path', {
        d: 'M11 3.5c.35 3.7 1.85 5.6 6 6.5-4.15.9-5.65 2.8-6 6.5-.35-3.7-1.85-5.6-6-6.5 4.15-.9 5.65-2.8 6-6.5Zm8 9c.18 1.85.92 2.8 2.5 3.25-1.58.45-2.32 1.4-2.5 3.25-.18-1.85-.92-2.8-2.5-3.25 1.58-.45 2.32-1.4 2.5-3.25Z',
      }));
    }

    const ERROR_KEYS = {
      'question-enhancer/empty': 'error.empty',
      'question-enhancer/too-long': 'error.tooLong',
      'question-enhancer/timeout': 'error.timeout',
      'question-enhancer/not-configured': 'error.config',
    };

    function errorKey(code) {
      return ERROR_KEYS[code] || 'error.generic';
    }

    /**
     * One mounted Client Remote contribution for the Host `questionEnhancer`
     * Service. Inputs use a strict codec because `$mount()` requires one; the
     * Host derives its SRC descriptor from the same public Remote decorator.
     */
    const enhancementContribution = {
      package: REMOTE_PACKAGE,
      descriptors: [{
        id: `${REMOTE_PACKAGE}#questionEnhancer/enhance`,
        service: 'questionEnhancer',
        namespace: 'questionEnhancer',
        method: 'enhance',
        invocation: { kind: 'direct' },
        parameters: [{
          name: 'request',
          description: 'The trimmed draft to rewrite.',
          wire: 'request',
          source: 'json',
          codec: {
            mode: 'strict',
            typeSymbol: `${REMOTE_PACKAGE}/client#EnhanceRequest`,
            create: () => ({
              parse(value) {
                if (value === null || typeof value !== 'object' || typeof value.text !== 'string') {
                  throw new TypeError('question-enhancer: request.text must be a string');
                }
                return { text: value.text };
              },
            }),
          },
        }],
        cancellation: { parameter: 'signal' },
        result: { mode: 'src-json' },
        description: 'Rewrite a prompt draft without executing its instructions.',
      }],
    };

    /**
     * Per-session proposal/run state shared by the toolbar and the dock card.
     * The data is intentionally memory-only: refreshing drops any proposal.
     */
    function createEnhancementStore(ctx) {
      const entries = new Map();
      let disposed = false;

      function entryFor(sessionId) {
        let entry = entries.get(sessionId);
        if (entry !== undefined) return entry;
        const listeners = new Set();
        entry = {
          state: { phase: 'idle', proposal: '', errorCode: '', sourceDraft: '' },
          listeners,
          controller: undefined,
          runSeq: 0,
          subscribe(listener) {
            listeners.add(listener);
            return () => { listeners.delete(listener); };
          },
          getSnapshot() {
            return entry.state;
          },
        };
        entries.set(sessionId, entry);
        return entry;
      }

      function publish(entry, next) {
        entry.state = {
          phase: next.phase,
          proposal: next.proposal || '',
          errorCode: next.errorCode || '',
          sourceDraft: next.sourceDraft || '',
        };
        for (const listener of [...entry.listeners]) listener();
      }

      function fail(entry, run, controller, code) {
        if (disposed || entry.runSeq !== run || controller.signal.aborted) return;
        if (entry.controller === controller) entry.controller = undefined;
        publish(entry, { phase: 'error', errorCode: code });
      }

      function enhance(sessionId, draft) {
        if (disposed) return;
        const entry = entryFor(sessionId);
        if (entry.state.phase === 'enhancing') return;
        const trimmed = typeof draft === 'string' ? draft.trim() : '';
        if (!trimmed) return;

        entry.runSeq += 1;
        const run = entry.runSeq;
        if (entry.controller !== undefined) entry.controller.abort();
        const controller = new AbortController();
        entry.controller = controller;
        publish(entry, { phase: 'enhancing', sourceDraft: trimmed });

        if (trimmed.length > CLIENT_MAX_INPUT_CHARS) {
          fail(entry, run, controller, 'question-enhancer/too-long');
          return;
        }

        let pending;
        try {
          // `$mount()` installs this namespace after the plugin's static
          // `inject` list is resolved. Reading `ctx.remote.questionEnhancer`
          // directly is therefore rejected by Cordis as an un-injected
          // service; `ctx.get()` resolves the associated `remote:<namespace>`
          // service mounted at call time.
          const namespace = ctx.get('remote:questionEnhancer');
          if (namespace === undefined || typeof namespace.enhance !== 'function') {
            throw new Error('question-enhancer: Remote namespace is unavailable');
          }
          pending = namespace.enhance({ text: trimmed }, controller.signal);
        } catch {
          fail(entry, run, controller, 'question-enhancer/failed');
          return;
        }

        Promise.resolve(pending).then((result) => {
          if (disposed || entry.runSeq !== run || controller.signal.aborted) return;
          if (entry.controller === controller) entry.controller = undefined;
          if (result === null || typeof result !== 'object' || result.ok !== true) {
            publish(entry, {
              phase: 'error',
              errorCode: result && result.error && typeof result.error.code === 'string'
                ? result.error.code
                : 'question-enhancer/failed',
            });
            return;
          }
          const text = result.value !== null && typeof result.value === 'object'
            && typeof result.value.text === 'string'
            ? result.value.text.trim()
            : '';
          if (!text) {
            publish(entry, { phase: 'error', errorCode: 'question-enhancer/failed' });
            return;
          }
          publish(entry, { phase: 'review', proposal: text, sourceDraft: trimmed });
        }, () => {
          fail(entry, run, controller, 'question-enhancer/failed');
        });
      }

      function cancel(sessionId) {
        const entry = entries.get(sessionId);
        if (entry === undefined || entry.state.phase !== 'enhancing') return;
        entry.runSeq += 1;
        if (entry.controller !== undefined) entry.controller.abort();
        entry.controller = undefined;
        publish(entry, { phase: 'idle' });
      }

      function discard(sessionId) {
        const entry = entries.get(sessionId);
        if (entry === undefined) return;
        publish(entry, { phase: 'idle' });
      }

      function accept(sessionId) {
        const entry = entries.get(sessionId);
        if (entry === undefined || entry.state.phase !== 'review') return;
        publish(entry, { phase: 'idle' });
      }

      function dispose() {
        disposed = true;
        for (const entry of entries.values()) {
          entry.runSeq += 1;
          if (entry.controller !== undefined) entry.controller.abort();
          entry.controller = undefined;
          entry.listeners.clear();
        }
        entries.clear();
      }

      return { entry: entryFor, enhance, cancel, discard, accept, dispose };
    }

    function QuestionEnhancerToolbar({ sessionId, useInput, store, t }) {
      const draft = useInput((state) => state.draft);
      const inputPhase = useInput((state) => state.phase);
      const entry = store.entry(sessionId);
      const state = useSyncExternalStore(entry.subscribe, entry.getSnapshot);
      const [viewerSession, setViewerSession] = useState(null);
      const enhanceRef = useRef(null);
      const previousPhase = useRef(state.phase);

      const enhancing = state.phase === 'enhancing';
      const reviewing = state.phase === 'review' && state.proposal.length > 0;
      const canEnhance = inputPhase === 'plain' && draft.trim().length > 0 && !enhancing;

      useEffect(() => {
        setViewerSession(null);
      }, [sessionId]);

      // Leaving the session or the plugin unmounts this toolbar; abort an
      // in-flight request for the session being left.
      useEffect(() => () => {
        store.cancel(sessionId);
      }, [sessionId, store]);

      // Editing or submitting the draft invalidates an in-flight request for
      // that draft. A completed proposal stays visible as stale instead.
      useEffect(() => {
        if (state.phase === 'enhancing'
          && (inputPhase !== 'plain' || draft.trim() !== state.sourceDraft)) {
          store.cancel(sessionId);
        }
      }, [state.phase, state.sourceDraft, draft, inputPhase, sessionId, store]);

      // After a card action removes its own button, return focus to Enhance
      // instead of leaving keyboard users on document.body.
      useEffect(() => {
        const previous = previousPhase.current;
        previousPhase.current = state.phase;
        if (state.phase !== 'idle' || previous === 'idle') return;
        const active = document.activeElement;
        if (active === null || active === document.body || !active.isConnected) {
          enhanceRef.current?.focus({ preventScroll: true });
        }
      }, [state.phase]);

      useEffect(() => {
        if (!reviewing && viewerSession === sessionId) setViewerSession(null);
      }, [reviewing, sessionId, viewerSession]);

      const onEnhance = useCallback(() => {
        if (!canEnhance) return;
        store.enhance(sessionId, draft);
      }, [canEnhance, draft, sessionId, store]);

      const viewerOpen = viewerSession === sessionId && reviewing;
      const reviewCardId = `dsh-qe-proposal-${encodeURIComponent(sessionId)}`;

      return h(Fragment, null,
        h('style', { key: 'styles' }, CSS),
        h('span', {
          className: 'dsh-qe-toolbar',
          role: 'group',
          'aria-label': t('group.aria'),
          'data-question-enhancer': 'toolbar',
        },
        h('button', {
          ref: enhanceRef,
          type: 'button',
          className: 'dsh-qe-tool',
          disabled: !canEnhance,
          onClick: onEnhance,
          title: t('enhance.title'),
          'aria-busy': enhancing ? 'true' : 'false',
          'data-question-enhancer': 'enhance',
        },
        enhancing
          ? h('span', { className: 'dsh-qe-spinner', 'aria-hidden': 'true' })
          : h(PencilSparklesIcon, { size: 15 }),
        h('span', null, enhancing ? t('action.enhancing') : t('action.enhance'))),
        h('button', {
          type: 'button',
          className: 'dsh-qe-tool',
          disabled: !reviewing,
          onClick: () => setViewerSession(sessionId),
          title: t('fulltext.title'),
          'data-question-enhancer': 'fulltext',
        }, t('action.fulltext'))),
        viewerOpen
          ? h(FulltextDialog, {
            text: state.proposal,
            onClose: () => setViewerSession(null),
            t,
            returnFocusId: reviewCardId,
          })
          : null);
    }

    function FulltextDialog({ text, onClose, t, returnFocusId }) {
      const dialogRef = useRef(null);
      const textRef = useRef(null);
      const previousFocus = useRef(null);
      const closeRef = useRef(onClose);
      closeRef.current = onClose;
      const [copyState, setCopyState] = useState('idle');
      const copyEpoch = useRef(0);
      const copyTimer = useRef(undefined);

      useEffect(() => {
        previousFocus.current = document.activeElement;
        textRef.current?.focus({ preventScroll: true });
        let dialog = dialogRef.current;
        const focusable = () => {
          if (dialog === null) return [];
          return [...dialog.querySelectorAll(
            'button:not([disabled]), [href], textarea:not([disabled]), input:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])',
          )].filter((item) => !item.hasAttribute('hidden') && item.getAttribute('aria-hidden') !== 'true');
        };
        const onKeyDown = (event) => {
          if (event.defaultPrevented || event.isComposing) return;
          if (event.key === 'Escape' && !event.shiftKey && !event.ctrlKey && !event.altKey && !event.metaKey) {
            event.preventDefault();
            event.stopImmediatePropagation();
            closeRef.current();
            return;
          }
          if (event.key !== 'Tab') return;
          const items = focusable();
          if (items.length === 0) {
            event.preventDefault();
            dialog?.focus({ preventScroll: true });
            return;
          }
          const first = items[0];
          const last = items[items.length - 1];
          if (!dialog.contains(document.activeElement)) {
            event.preventDefault();
            (event.shiftKey ? last : first).focus();
          } else if (event.shiftKey && document.activeElement === first) {
            event.preventDefault();
            last.focus();
          } else if (!event.shiftKey && document.activeElement === last) {
            event.preventDefault();
            first.focus();
          }
        };
        document.addEventListener('keydown', onKeyDown, true);
        return () => {
          document.removeEventListener('keydown', onKeyDown, true);
          copyEpoch.current += 1;
          if (copyTimer.current !== undefined) clearTimeout(copyTimer.current);
          const reviewCard = typeof returnFocusId === 'string'
            ? document.getElementById(returnFocusId)
            : null;
          const target = reviewCard ?? previousFocus.current;
          if (target instanceof HTMLElement && target.isConnected) target.focus({ preventScroll: true });
        };
      }, [returnFocusId]);

      const onCopy = () => {
        const clipboard = typeof navigator !== 'undefined' ? navigator.clipboard : undefined;
        if (clipboard === undefined || typeof clipboard.writeText !== 'function') {
          setCopyState('failed');
          return;
        }
        const epoch = copyEpoch.current;
        clipboard.writeText(text).then(() => {
          if (epoch !== copyEpoch.current) return;
          setCopyState('copied');
          if (copyTimer.current !== undefined) clearTimeout(copyTimer.current);
          copyTimer.current = setTimeout(() => {
            if (epoch === copyEpoch.current) setCopyState('idle');
          }, 2000);
        }, () => {
          if (epoch !== copyEpoch.current) return;
          setCopyState('failed');
        });
      };

      const copyMessage = copyState === 'copied'
        ? t('dialog.copySuccess')
        : copyState === 'failed' ? t('dialog.copyFailed') : '';

      return createPortal(h(Fragment, null,
        h('style', { key: 'styles' }, CSS),
        h('div', {
          key: 'overlay',
          className: 'dsh-qe-overlay',
        },
        h('div', {
          className: 'dsh-qe-backdrop',
          'aria-hidden': 'true',
          onMouseDown: onClose,
        }),
        h('div', {
          ref: dialogRef,
          className: 'dsh-qe-dialog',
          role: 'dialog',
          'aria-modal': 'true',
          'aria-labelledby': 'dsh-qe-dialog-title',
          'aria-describedby': 'dsh-qe-dialog-description',
          tabIndex: -1,
        },
        h('div', { className: 'dsh-qe-dialogHeader' },
          h('div', { className: 'dsh-qe-dialogHeading' },
            h('h2', { id: 'dsh-qe-dialog-title', className: 'dsh-qe-dialogTitle' }, t('dialog.title')),
            h('p', { id: 'dsh-qe-dialog-description', className: 'dsh-qe-dialogDesc' }, t('dialog.description'))),
          h('button', {
            type: 'button',
            className: 'dsh-qe-iconBtn',
            onClick: onClose,
            title: t('action.close'),
            'aria-label': t('action.close'),
          }, h(CloseIcon, { size: 16 }))),
        h('div', {
          ref: textRef,
          className: 'dsh-qe-fulltext',
          tabIndex: 0,
          role: 'region',
          'aria-label': t('dialog.panelAria'),
          'data-question-enhancer': 'fulltext-panel',
        }, text),
        h('div', {
          className: 'dsh-qe-status',
          role: 'status',
          'aria-live': 'polite',
        }, copyMessage),
        h('div', { className: 'dsh-qe-dialogActions' },
          h('button', {
            type: 'button',
            className: 'dsh-qe-btn dsh-qe-btnSm',
            onClick: onCopy,
            'data-question-enhancer': 'copy',
          }, t('action.copy')),
          h('button', {
            type: 'button',
            className: 'dsh-qe-btn dsh-qe-btnSm dsh-qe-btnPrimary',
            onClick: onClose,
          }, t('action.done'))))),
        ), document.body);
    }

    /**
     * Let a clipped two-line proposal preview expand in place. The toggle is
     * measured from the actually rendered preview, so short proposals keep the
     * compact card without a control that would do nothing.
     */
    function useExpandablePreview(phase, sessionId, proposal) {
      const [expandedKey, setExpandedKey] = useState('');
      const [overflowKey, setOverflowKey] = useState('');
      const previewRef = useRef(null);
      const reviewKey = phase === 'review' ? `${sessionId}\u0000${proposal}` : '';
      const expanded = reviewKey !== '' && expandedKey === reviewKey;
      const expandable = reviewKey !== '' && (expanded || overflowKey === reviewKey);

      // Never carry an open preview into another phase or session.
      useEffect(() => {
        if (phase !== 'review') {
          setExpandedKey('');
          setOverflowKey('');
        }
      }, [phase]);
      useEffect(() => {
        setExpandedKey('');
        setOverflowKey('');
      }, [sessionId]);

      useEffect(() => {
        if (phase !== 'review' || expanded) return undefined;
        const preview = previewRef.current;
        if (preview === null) return undefined;
        const measure = () => {
          const overflows = preview.scrollHeight > preview.clientHeight + 1;
          setOverflowKey(current => {
            const next = overflows ? reviewKey : '';
            return current === next ? current : next;
          });
        };
        measure();
        if (typeof ResizeObserver === 'function') {
          const observer = new ResizeObserver(measure);
          observer.observe(preview);
          return () => observer.disconnect();
        }
        if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
          window.addEventListener('resize', measure);
          return () => window.removeEventListener('resize', measure);
        }
        return undefined;
      }, [phase, expanded, reviewKey]);

      const toggle = useCallback(() => {
        if (reviewKey === '') return;
        setExpandedKey(current => current === reviewKey ? '' : reviewKey);
      }, [reviewKey]);

      return { previewRef, expanded, expandable, toggle };
    }

    function QuestionEnhancerDock({ sessionId, useInput, inputActions, store, t }) {
      const draft = useInput((input) => input.draft);
      const inputPhase = useInput((input) => input.phase);
      const hasReferences = useInput((input) => input.occurrences.length > 0);
      const entry = store.entry(sessionId);
      const state = useSyncExternalStore(entry.subscribe, entry.getSnapshot);
      const cardRef = useRef(null);
      const cancelRef = useRef(null);
      const previousPhase = useRef(state.phase);
      const phase = state.phase;
      const stale = phase === 'review'
        && (inputPhase !== 'plain' || draft.trim() !== state.sourceDraft);
      const reviewCardId = `dsh-qe-proposal-${encodeURIComponent(sessionId)}`;
      const hintId = `dsh-qe-review-hint-${encodeURIComponent(sessionId)}`;
      const previewId = `dsh-qe-preview-${encodeURIComponent(sessionId)}`;
      const preview = useExpandablePreview(phase, sessionId, state.proposal);

      // Move focus only when it is still on our controls or fell back to the
      // document. Never steal focus from someone who returned to typing.
      // Use is deliberately not focused automatically: an accidental Enter
      // should not replace the draft. The proposal card itself takes focus.
      useEffect(() => {
        const previous = previousPhase.current;
        previousPhase.current = phase;
        if (previous === phase) return;
        const active = document.activeElement;
        const ours = active === null || active === document.body || !active.isConnected
          || (active instanceof Element && active.closest('[data-question-enhancer]') !== null);
        if (!ours) return;
        if (phase === 'enhancing') cancelRef.current?.focus({ preventScroll: true });
        else if (phase === 'review' || phase === 'error') cardRef.current?.focus({ preventScroll: true });
      }, [phase]);

      const onUse = useCallback(() => {
        const proposal = entry.getSnapshot().proposal;
        if (!proposal || stale) return;
        // Host-sanctioned draft replacement: plain text, never submit().
        inputActions.setDraft(proposal);
        store.accept(sessionId);
      }, [entry, inputActions, sessionId, stale, store]);

      if (phase === 'idle') return null;

      let card;
      if (phase === 'enhancing') {
        card = h('section', {
          className: 'dsh-qe-card',
          role: 'status',
          'aria-live': 'polite',
          'data-question-enhancer': 'progress',
        },
        h('div', { className: 'dsh-qe-cardHeader' },
          h('h3', { className: 'dsh-qe-title' },
            h('span', { className: 'dsh-qe-titleIcon', 'aria-hidden': 'true' }, h(SparkIcon, { size: 15 })),
            h('span', null, t('progress.title'))),
          h('button', {
            ref: cancelRef,
            type: 'button',
            className: 'dsh-qe-btn dsh-qe-btnSm',
            onClick: () => store.cancel(sessionId),
            'data-question-enhancer': 'cancel',
          }, t('action.cancel'))),
        h('div', {
          className: 'dsh-qe-progress',
          role: 'progressbar',
          'aria-label': t('progress.aria'),
        }, h('div', { className: 'dsh-qe-progressBar' })),
        h('p', { className: 'dsh-qe-subtle' }, t('progress.detail')));
      } else if (phase === 'error') {
        card = h('section', {
          ref: cardRef,
          className: 'dsh-qe-card',
          role: 'alert',
          tabIndex: -1,
          'data-tone': 'error',
          'data-question-enhancer': 'error',
        },
        h('div', { className: 'dsh-qe-cardHeader' },
          h('div', { className: 'dsh-qe-errorBody' },
            h('span', { className: 'dsh-qe-titleIcon dsh-qe-titleIconError', 'aria-hidden': 'true' }, h(WarningIcon, { size: 16 })),
            h('div', { className: 'dsh-qe-errorText' },
              h('h3', { className: 'dsh-qe-title' }, t('error.title')),
              h('p', { className: 'dsh-qe-errorMessage' }, t(errorKey(state.errorCode))))),
          h('button', {
            type: 'button',
            className: 'dsh-qe-btn dsh-qe-btnSm',
            onClick: () => store.discard(sessionId),
            'data-question-enhancer': 'dismiss-error',
          }, t('action.close'))));
      } else {
        card = h('section', {
          ref: cardRef,
          id: reviewCardId,
          className: 'dsh-qe-card',
          'aria-label': t('review.title'),
          'aria-describedby': hintId,
          'data-question-enhancer': 'proposal',
          'data-stale': stale ? 'true' : undefined,
          tabIndex: -1,
          onKeyDown(event) {
            if (event.key !== 'Escape' || event.shiftKey || event.ctrlKey || event.altKey || event.metaKey) return;
            event.preventDefault();
            event.stopPropagation();
            store.discard(sessionId);
          },
        },
        h('span', { className: 'dsh-qe-srOnly', role: 'status', 'aria-live': 'polite' }, t('review.announce')),
        h('div', { className: 'dsh-qe-cardHeader' },
          h('h3', { className: 'dsh-qe-title' },
            h('span', { className: 'dsh-qe-titleIcon', 'aria-hidden': 'true' }, h(SparkIcon, { size: 15 })),
            h('span', null, t('review.title')))),
        h('div', {
          ref: preview.previewRef,
          id: previewId,
          className: preview.expanded ? 'dsh-qe-preview dsh-qe-previewExpanded' : 'dsh-qe-preview',
          role: 'region',
          'aria-label': t('review.previewAria'),
          tabIndex: preview.expanded ? 0 : undefined,
          'data-question-enhancer': 'preview',
          'data-expanded': preview.expanded ? 'true' : undefined,
        }, state.proposal),
        h('div', { className: 'dsh-qe-footer' },
          h('span', {
            id: hintId,
            className: stale ? 'dsh-qe-hint dsh-qe-hintStale' : 'dsh-qe-hint',
            role: 'status',
            'aria-live': 'polite',
          }, stale
            ? t('review.stale')
            : hasReferences ? t('review.refWarning') : t('review.hint')),
          h('div', { className: 'dsh-qe-actions' },
            preview.expandable
              ? h('button', {
                type: 'button',
                className: 'dsh-qe-btn dsh-qe-btnSm',
                onClick: preview.toggle,
                title: preview.expanded ? t('review.collapseTitle') : t('review.expandTitle'),
                'aria-expanded': preview.expanded ? 'true' : 'false',
                'aria-controls': previewId,
                'data-question-enhancer': 'toggle-preview',
              }, preview.expanded ? t('action.collapse') : t('action.expand'))
              : null,
            h('button', {
              type: 'button',
              className: 'dsh-qe-btn dsh-qe-btnSm',
              onClick: () => store.discard(sessionId),
              'data-question-enhancer': 'discard',
            }, t('action.discard')),
            h('button', {
              type: 'button',
              className: 'dsh-qe-btn dsh-qe-btnSm dsh-qe-btnPrimary',
              onClick: onUse,
              disabled: stale,
              'data-question-enhancer': 'use',
            }, t('action.use')))));
      }

      return h(Fragment, null,
        h('style', { key: 'styles' }, CSS),
        h('div', { key: 'dock', className: 'dsh-qe-dock' }, card));
    }

    async function apply(ctx) {
      const store = createEnhancementStore(ctx);
      ctx.effect(() => () => store.dispose(), 'question-enhancer: proposals');

      ctx.effect(
        () => ctx.locale.register(NS, { zh, en }),
        'question-enhancer: dictionaries',
      );

      // The returned disposer is owned by the effect `$mount()` registers on
      // this plugin's context, so unloading removes the Remote namespace.
      await ctx.remote.$mount(enhancementContribution);

      ctx.slots.inject('conversation.input.left', () => ctx.slots.register({
        name: 'conversation.input.left',
        id: 'question-enhancer-toolbar',
        order: 10,
        locale: NS,
        inject: () => ({ store }),
      }, QuestionEnhancerToolbar));

      ctx.slots.inject('conversation.input.dock', () => ctx.slots.register({
        name: 'conversation.input.dock',
        id: 'question-enhancer',
        order: -10,
        locale: NS,
        inject: () => ({ store }),
      }, QuestionEnhancerDock));
    }

    return { inject: ['slots', 'remote', 'locale'], apply };
  },
});
