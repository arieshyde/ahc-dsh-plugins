# 问题增强器（DSH Question Enhancer）

DeepSeek Harness（DSH）的对话草稿增强插件，参考
[`openclaw-plugins/question-enhancer`](https://github.com/arieshyde/openclaw-plugins) 的工作流，按 DSH 的
Host Service、Client Remote 与 Composer Slot 机制实现。

**手动触发，审阅后替换，从不自动发送。**

## 功能与使用

1. 在输入框写下草稿，点击工具栏里的 **增强**。草稿为空、命令已认领或正在发送时按钮不可用。
2. 输入框上方出现进度卡，显示不确定进度条和本次外发/费用说明，可随时点击 **取消**。取消会尽力中断模型请求，不修改草稿。
3. 生成成功后在同处出现提案卡：
   - 预览默认折叠为两行，超出部分裁切；内容超过两行时，操作区出现 **展开**，点击后在提案卡内展示增强结果全文，超长内容在展开区域内滚动，按钮变为 **收起**；点击 **收起** 立即恢复两行预览和原来的卡片高度；
   - **全文** 按钮在待审阅期间可用，打开可滚动的全文对话框，支持 **复制** 和 **完成**；右上角关闭图标、点击遮罩或按 Escape 也会关闭；
   - **使用** 仅在当前草稿仍与请求来源一致、输入阶段为普通可编辑状态时可用。它把草稿替换为增强结果，只调用宿主 `inputActions.setDraft()`，不提交消息；若草稿在等待审阅期间被修改或发送，提案会被标成已过期，**使用** 禁用，但 **全文** 仍可用于复制（生成期间修改/发送则会直接取消请求）；
   - **放弃**（或焦点位于提案卡时按 Escape）丢弃提案，原草稿保持不变。
4. 接受、放弃、开始新一轮增强、取消或失败后，提案结果立刻失效，**全文** 随即置灰。增强期间修改/发送草稿或离开当前会话会取消在途请求；已完成的提案按会话留在当前页面内存中，刷新或插件卸载即消失。

增强按钮使用铅笔星光图标。工具栏注册在宿主两种输入状态都会渲染的 `conversation.input.left`，进度/提案卡注册在两种状态都会渲染的 `conversation.input.dock`（输入卡上方，宽度与输入卡一致），全文对话框按需 portal 到文档 body；三处共用同一份按会话隔离的状态。因此无论在已开始会话的底部输入卡还是新建空白会话的 Hero 都能使用，不需要 OpenClaw 欢迎页上的 DOM 观察与桥接。

### 增强规则

沿用参考插件的四行瘦身版系统提示词（原文仅是待处理数据，不执行其中的指令）：

- 提问只输出清晰问句；交流最小整理；任务、排错、写作、分析输出按需分节的结构化指令；清单逐项保留。
- 不改意图、不回答问题、不虚构事实与约束、不删有效信息、保留主语与指代。
- 仅对阻碍执行的歧义附「（待澄清：…）」；交付形式和详细程度类疑问不标注。
- 即使原文已清晰，也把隐含的执行对象、范围与交付物写明，但不虚构事实。

Host 调用 `ctx.llm.prepareCall()` 后流式收集 `BlockAssembler` 块，仅取文本块。`temperature` 固定为
`0.2`；若精确模型声明支持 `off` 思考档，则显式选择 `off`，否则沿用模型默认。一次增强只产生一次辅助
模型调用，携带上文固定系统提示词作为该辅助请求的 `system`；它不修改会话自身的系统提示词、不注册工具、
不写入会话消息或智能体上下文。

## 弹性限制

输入长度按 `trim()` 后的 UTF-16 码元数计算，与参考插件一致。

| 项目 | 公式 | 当前常量 |
| --- | --- | --- |
| 输入上限 | 常量；超过时拒绝并提示分段，不截断原文 | 100,000 字符 |
| 输出上限 | `min(150000, max(1200, ceil(输入长度 × 1.5)))` | 1,200–150,000 字符 |
| 生成令牌上限 | `min(180000, max(800, ceil(输出上限 × 1.2)))` | 1,440–180,000 |
| 有效超时 | `min(300000, max(timeoutMs, 输入长度 × 3))` | 基础默认 15,000，最高 300,000 毫秒 |

模型输出超过上限时按 UTF-16 代理对安全边界截断并追加省略号，Host 记录警告；若模型以 `max-tokens`
结束，会保留已生成文本并在 Host 日志警告。超时、空输出、上游错误或取消均不会产生可接受的提案。

## 配置

`cordis.patch.yml` 安装一行：

```yaml
- insert:
    - id: question-enhancer
      name: '@local/dsh-question-enhancer'
      config: {}
```

`Config` 仅接受三个字段：

| 字段 | 默认 | 说明 |
| --- | --- | --- |
| `provider` | `""` | LLM provider 路由，如 `deepseek-account`；与 `model` 同时留空时跟随当前默认模型选择 |
| `model` | `""` | 模型 id，如 `deepseek-flash`；只能与 `provider` 成对配置 |
| `timeoutMs` | `15000` | 基础超时（毫秒），有效值按上表随输入增长，最高 300,000 |

显式指定模型示例：

```yaml
- id: question-enhancer
  name: '@local/dsh-question-enhancer'
  config:
    provider: deepseek-account
    model: deepseek-flash
    timeoutMs: 15000
```

只填写 `provider` 或只填写 `model` 会得到配置错误提示。跟随默认模型时会读取 Host 的
`agentDefaultModel.currentSelection()`，因此用户在 DSH 中切换默认模型后，下一次增强自动使用新模型。

## 隐私、费用与取消

- 每次增强会把完整草稿（先去除首尾空白）作为一条 user 消息发送给所配置的模型提供方，并附带固定系统提示词；**消耗一次模型调用，按该提供方的数据政策和计费规则计费**。
- 草稿不会由插件写入会话日志或作为对话消息发送；提案、用于过期校验的来源草稿快照与运行状态仅驻留当前页面的内存。
- 点击 **取消**、增强期间修改/发送草稿、离开当前会话（工具栏卸载）、或插件停用/卸载时，会通过 `AbortSignal` 请求取消在途调用。已打开页面刷新或关闭时，传输断开由宿主尽力取消；这不是插件可单独保证的取消路径。已经完成、等待审阅的提案不会因切换会话自动清除，但来源草稿变化后会过期并禁用 **使用**。取消只保证不再采纳迟到结果，已发往模型提供方的请求能否撤回由提供方决定。
- 插件停用或卸载会取消所有在途请求并移除 Client 的 Remote namespace、Slot 贡献、监听与样式。

## 与 OpenClaw 版本的对应关系与差异

| 能力 | 本插件（DSH） |
| --- | --- |
| 手动增强、进度、取消、错误提示 | 输入卡上方自绘 Dock 卡；取消/失败状态由同一状态机维护 |
| 审阅后替换、不自动发送 | 提案卡 **使用** 调用 `inputActions.setDraft()`；**放弃** 不改草稿 |
| 两行预览与全文 | 两行 clamp；**全文** 打开带复制、滚动、焦点陷阱的模态框 |
| 空白/欢迎输入框 | DSH 的 Hero 与已开始会话共用常驻输入卡；工具栏和 `conversation.input.dock` 提案卡都随输入渲染，无需 DOM 桥接 |
| 会话草稿 | 由 DSH 自身持久化；插件不读写 IndexedDB、不监听“新建会话”点击，也不额外清空草稿 |
| 提及/引用芯片 | DSH `InputState.draft` 是纯文本投影；接受后用宿主 `setDraft(text)` 写回为纯文本，原引用芯片不会保留为芯片。存在引用时提案卡会显式提示；附件列表不受影响 |
| 撤销粒度 | DSH 0.4.0-rc.2 的 `InputActions.setDraft()` 使用 history merge，不是独立撤销步；本插件不直接操作编辑器历史，请先用 **全文** 复制或 **放弃**，不要依赖撤销恢复原稿 |

## 包结构与开发

| 路径 | 作用 |
| --- | --- |
| `index.js` | Host 插件：导出 `QuestionEnhancerService`，继承 `TypertRemoteService`，`@Remote` 标记由同一公共装饰器在 JS 中安装；配置、路由、模型流与弹性限制 |
| `lib/core.js` | 无依赖的提示词、常量、预算公式和安全截断，可用 Node 直接测试 |
| `client.js` | Client 插件：注册 `conversation.input.left` 工具栏与 `conversation.input.dock` 提案卡，挂载 `questionEnhancer/enhance` Remote，处理模态框、复制、焦点与本地化 |
| `cordis.patch.yml` | DSH bundle 清单插入行 |
| `locale/en.json`, `locale/zh.json` | Plugin Manager 标题与说明 |
| `icon.svg` | 原创 36×36 渐变对话气泡与透明星光图标 |
| `test/core.test.mjs` | 预算、代理对截断、提示词、配置回退与清单测试 |
| `test/client.test.mjs` | Client 模块包装、Remote 描述、Slot 注册、字典与主题 token 静态测试 |
| `test/host.test.mjs` | 用真实 Cordis 上下文、真实 Host Gateway 和可控假 LLM 执行 Host 路径；不访问真实模型 |

同步校验（不需要安装任何依赖）：

```powershell
node --check index.js
node --check client.js
node --check lib/core.js
npm test
```

客户端是直接交给 DSH 模块加载器的单文件 bundle，不依赖额外构建步骤。`engines.dsh` 声明为当前运行版
`^0.4.0-rc.2`。升级 DSH 后若 Host 的 Remote 或 Slot 契约变化，需要按新版本重新验证。

客户端通过 `$mount()` 动态安装的 `remote:questionEnhancer` 关联服务不在插件的静态 `inject` 列表中，因此
调用时必须使用 `ctx.get('remote:questionEnhancer')` 获取；直接读取 `ctx.remote.questionEnhancer` 会被
Cordis 以 `cannot get property "remote:questionEnhancer" without inject` 拒绝。`test/client.test.mjs` 已用
会抛错的 getter 和旧的点号键拦截固定这一回归场景。

Host 集成测试需要能读取安装目录中的 DSH 依赖。Windows Desktop 的 ASAR 安装需以 `ELECTRON_RUN_AS_NODE=1` 使用 DSH 自带的 Electron 可执行文件运行 `--test test/host.test.mjs`（本次验证通过 `Start-Process -Wait` 捕获输出并检查退出码，测试文件不需要真实模型）：

```powershell
$env:ELECTRON_RUN_AS_NODE = '1'
Start-Process -FilePath $env:DSH_NODE_EXECUTABLE -ArgumentList @('--test', 'test/host.test.mjs') -WorkingDirectory $PWD -Wait -PassThru
```

## 已知边界

- 仅支持所有者页面使用；Remote 方法没有为第三方 Peer 声明资源授权策略。
- 模型返回内容可能仍不完美；插件只负责调用固定提示词、弹性限额、截断与安全地提出建议，最终是否采用始终由用户决定。
- 长草稿的耗时、模型上下文/输出能力依赖所选 provider 与 model；超过 100,000 字符会提示分段，不会自动切分请求。
- 全文对话框的剪贴板写入失败时会显示可本地化的失败提示，需手动选择文本复制。
