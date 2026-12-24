/**
 * Host half of the question enhancer.
 *
 * One manually triggered Remote method calls the configured model, bounded by
 * input/output/token/time budgets. It never sends a conversation message,
 * registers an agent tool, or modifies a session draft itself: replacement is
 * a deliberate Client action taken only after the user accepts the proposal.
 */
import { createRequire } from 'node:module';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import {
  DEFAULT_TIMEOUT_MS,
  MANUAL_SYSTEM_PROMPT,
  MAX_INPUT_CHARS,
  MAX_TIMEOUT_MS,
  calculateBudget,
  limitManualOutput,
  readPositiveInteger,
} from './lib/core.js';

/**
 * A linked local bundle lives outside the DSH installation's node_modules, so
 * bare imports of packages shipped with DSH do not resolve from this file.
 * Resolve them from the running installation anchor instead. Falling back to
 * a bare import keeps the module usable when a bundler or test setup provides
 * ordinary package resolution.
 */
async function importShipped(specifier) {
  const candidates = [];
  if (typeof process.env.DSH_INSTALL_DIR === 'string' && process.env.DSH_INSTALL_DIR) {
    candidates.push(process.env.DSH_INSTALL_DIR);
  }
  // Electron exposes process.resourcesPath in the main process; execPath is a
  // second way to locate the packaged Desktop layout.
  const resources = typeof process.resourcesPath === 'string'
    ? process.resourcesPath
    : path.join(path.dirname(process.execPath), 'resources');
  candidates.push(
    path.join(path.dirname(process.execPath), 'resources', 'app.asar', 'dsh', 'node_modules', '@deepseek-ai', 'dsh'),
    path.join(resources, 'app.asar', 'dsh', 'node_modules', '@deepseek-ai', 'dsh'),
    path.join(resources, 'app', 'dsh', 'node_modules', '@deepseek-ai', 'dsh'),
  );
  for (const installDirectory of [...new Set(candidates)]) {
    let resolved;
    try {
      const fromInstallation = createRequire(path.join(installDirectory, 'package.json'));
      resolved = fromInstallation.resolve(specifier);
    } catch (error) {
      if (error?.code !== 'MODULE_NOT_FOUND' && error?.code !== 'ERR_MODULE_NOT_FOUND') throw error;
      continue;
    }
    // Do not swallow an import failure: that usually means the installation
    // was found but the module itself could not load, which is actionable.
    return await import(pathToFileURL(resolved).href);
  }
  return import(specifier);
}

const zModule = await importShipped('@deepseek-ai/schemastery');
const z = zModule.default ?? zModule;
const { BlockAssembler } = await importShipped('@deepseek-ai/dsh-llm');
const { extractTextContent } = await importShipped('@deepseek-ai/dsh-llm/message');
const { Remote, RemoteError, TypertRemoteService } = await importShipped('@deepseek-ai/dsh-typert-protocol');

const SERVICE_KEY = 'questionEnhancer';

const ERROR_CODES = Object.freeze({
  empty: 'question-enhancer/empty',
  tooLong: 'question-enhancer/too-long',
  cancelled: 'question-enhancer/cancelled',
  timeout: 'question-enhancer/timeout',
  failed: 'question-enhancer/failed',
  notConfigured: 'question-enhancer/not-configured',
});

function enhanceError(code, message, cause) {
  return new RemoteError(code, message, {}, cause === undefined ? undefined : { cause });
}

function describeError(error) {
  const message = error instanceof Error ? error.message : String(error);
  return message.slice(0, 300);
}

/**
 * A Service subclass cannot use TypeScript decorator syntax in this plain-JS
 * bundle. Invoke the same public `Remote` decorator through a minimal standard
 * decorator context and run its initializer when the Service is constructed.
 */
const enhanceMarkerInitializers = [];

/**
 * Host model-call service exposed to owner Clients as `questionEnhancer.enhance`.
 */
export class QuestionEnhancerService extends TypertRemoteService {
  /** The LLM runtime is required before this Service activates. */
  static inject = ['llm'];

  /** Validated configuration; empty provider/model follows the default model selection. */
  static Config = z.object({
    provider: z.string().default('').description('LLM provider route. Leave blank with model to use the default model selection.'),
    model: z.string().default('').description('LLM model id. Leave blank with provider to use the default model selection.'),
    timeoutMs: z.number().step(1).min(1).max(MAX_TIMEOUT_MS).default(DEFAULT_TIMEOUT_MS)
      .description('Base enhancement timeout in milliseconds; grows with draft length up to 300000 ms.'),
  });

  constructor(ctx, config = {}) {
    super(ctx, SERVICE_KEY);
    this.provider = typeof config.provider === 'string' ? config.provider.trim() : '';
    this.model = typeof config.model === 'string' ? config.model.trim() : '';
    this.timeoutMs = Math.min(
      MAX_TIMEOUT_MS,
      readPositiveInteger(config.timeoutMs, DEFAULT_TIMEOUT_MS),
    );
    for (const initialize of enhanceMarkerInitializers) initialize.call(this);
  }

  /**
   * Use an explicit provider/model pair when both were configured, otherwise
   * follow the account's current default model selection at call time.
   * @returns {{ provider: string, model: string }}
   */
  resolveRoute() {
    if (this.provider && this.model) {
      return { provider: this.provider, model: this.model };
    }
    if (this.provider || this.model) {
      throw enhanceError(
        ERROR_CODES.notConfigured,
        '增强模型配置不完整：请同时设置 provider 和 model。',
      );
    }
    let selection;
    try {
      selection = this.ctx.get('agentDefaultModel')?.currentSelection?.();
    } catch {
      selection = undefined;
    }
    if (typeof selection?.provider === 'string' && selection.provider.trim()
      && typeof selection?.model === 'string' && selection.model.trim()) {
      return { provider: selection.provider.trim(), model: selection.model.trim() };
    }
    throw enhanceError(
      ERROR_CODES.notConfigured,
      '未配置可用的增强模型。请在问题增强器配置中填写 provider 和 model。',
    );
  }

  /**
   * Rewrite one draft without executing its instructions.
   * @param {{ text: string }} request draft text supplied by the owner Client
   * @param {AbortSignal} signal carrier cancellation signal
   * @returns {Promise<{ text: string }>} the trimmed, bounded proposal
   */
  async enhance(request, signal) {
    const rawText = request?.text;
    const text = typeof rawText === 'string' ? rawText.trim() : '';
    if (!text) {
      throw enhanceError(ERROR_CODES.empty, '请输入要增强的提示词草稿。');
    }
    const inputLength = text.length;
    if (inputLength > MAX_INPUT_CHARS) {
      throw enhanceError(ERROR_CODES.tooLong, `草稿超过 ${MAX_INPUT_CHARS} 字符上限，请分段增强。`);
    }

    const route = this.resolveRoute();
    const { outputCap, maxTokens, effectiveTimeoutMs } = calculateBudget(inputLength, this.timeoutMs);
    if (signal?.aborted) {
      throw enhanceError(ERROR_CODES.cancelled, '已取消提示词增强。');
    }

    const controller = new AbortController();
    const onCallerAbort = () => {
      if (!controller.signal.aborted) controller.abort(signal.reason);
    };
    signal?.addEventListener('abort', onCallerAbort, { once: true });
    let timedOut = false;
    const timeoutHandle = setTimeout(() => {
      timedOut = true;
      controller.abort(new Error('question-enhancer timeout'));
    }, effectiveTimeoutMs);

    try {
      const prepared = await this.ctx.llm.prepareCall({
        provider: route.provider,
        model: route.model,
        maxTokens,
        temperature: 0.2,
      }, controller.signal, (controls, modelInfo) => {
        // Rewriting needs no long reasoning chain. Select "off" only when the
        // exact model advertises it; all other routes keep their own defaults.
        const off = modelInfo.reasoning?.efforts?.find(effort => effort.id === 'off');
        return off === undefined ? controls : { ...controls, reasoningEffort: off.id };
      });

      const assembler = new BlockAssembler();
      const options = {
        ...prepared.config,
        messages: [{
          role: 'user',
          content: [{ type: 'text', text: `请优化以下提示词草稿：\n${text}` }],
        }],
        system: MANUAL_SYSTEM_PROMPT,
        purpose: 'question-enhancer.manual',
        signal: controller.signal,
      };
      for await (const chunk of prepared.stream(options)) {
        controller.signal.throwIfAborted();
        assembler.push(chunk);
      }
      controller.signal.throwIfAborted();

      const finish = assembler.finish;
      if (finish.kind === 'error' || finish.kind === 'aborted') {
        throw new Error(finish.failure?.message || `模型调用以 ${finish.kind} 结束`);
      }
      if (finish.kind === 'max-tokens') {
        this.ctx.logger.warn('提示词增强达到本次模型输出令牌上限，结果可能未完整结束。');
      }

      const enhancedText = extractTextContent(assembler.blocks()).trim();
      if (!enhancedText) throw new Error('模型返回空内容');

      const limitedText = limitManualOutput(enhancedText, outputCap);
      if (limitedText !== enhancedText) {
        this.ctx.logger.warn(
          `提示词增强输出已截断：原始长度=${enhancedText.length}，输出上限=${outputCap}。`,
        );
      }
      return { text: limitedText };
    } catch (error) {
      if (timedOut) {
        this.ctx.logger.warn(`手动提示词增强超时（${effectiveTimeoutMs} 毫秒）。`);
        throw enhanceError(ERROR_CODES.timeout, '提示词增强超时，请稍后重试。');
      }
      if (signal?.aborted) {
        throw enhanceError(ERROR_CODES.cancelled, '已取消提示词增强。', error);
      }
      if (error instanceof RemoteError) throw error;
      this.ctx.logger.warn(`手动提示词增强失败：${describeError(error)}`);
      throw enhanceError(ERROR_CODES.failed, '提示词增强失败，请稍后重试。', error);
    } finally {
      clearTimeout(timeoutHandle);
      signal?.removeEventListener('abort', onCallerAbort);
    }
  }
}

Remote(QuestionEnhancerService.prototype.enhance, {
  kind: 'method',
  name: 'enhance',
  static: false,
  private: false,
  access: {
    has: () => true,
    get: () => QuestionEnhancerService.prototype.enhance,
  },
  addInitializer(initializer) {
    enhanceMarkerInitializers.push(initializer);
  },
});

export default QuestionEnhancerService;
