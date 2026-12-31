# ahc-dsh-plugins

[DeepSeek Harness（DSH）](https://github.com/deepseek-ai/deepseek-harness) 的插件集合。每个顶层子目录都是一个独立的 DSH 插件 bundle，可单独安装和启用。

## 插件

| 插件 | 简介 |
| --- | --- |
| [question-enhancer](./question-enhancer/README.md) | 问题增强器：在输入框把草稿改写为更清晰、更可执行的版本，审阅后才替换，不自动发送。 |

### question-enhancer

**手动触发，审阅后替换，从不自动发送。**

在会话输入框写好草稿后，点击工具栏的 **增强**：

1. 输入卡上方显示进度卡，可随时 **取消**；取消不会修改草稿。
2. 完成后，同处显示提案卡。默认预览两行，内容较长时可点 **展开** 在卡内查看全文、点 **收起** 恢复两行预览；也可以打开 **全文** 对话框，再选择 **使用** 或 **放弃**。
3. **使用** 只替换当前草稿，不会提交消息；若等待审阅期间草稿被修改或发送，提案会标为已过期并禁用 **使用**。

- 支持普通会话和新建空白会话的输入框，工具栏与进度/审阅卡共用按会话隔离的状态。
- 默认跟随 DSH 当前默认模型，也可通过 `provider`、`model` 与 `timeoutMs` 配置。
- 每次增强都会把草稿发送给所选模型提供方，并消耗一次模型调用。

完整工作流、弹性限制、隐私与费用说明、配置示例及已知边界见 [插件说明](./question-enhancer/README.md)。

## 安装

要求 DSH `^0.4.0-rc.2`。插件为纯 JavaScript，无需构建，也没有第三方运行时依赖。

1. 在 DSH 打开 **Plugins** 页面，选择 **Add plugin**。
2. 选中本仓库中的 `question-enhancer` 目录。
3. 启用后，在会话输入框的工具栏中即可看到 **增强**。

## 开发与验证

```powershell
Set-Location question-enhancer
npm run check
npm test
```

`npm run check` 检查 JavaScript 入口的语法；`npm test` 运行不依赖 DSH 安装的预算、提示词、清单和客户端逻辑测试。Host 集成测试需要解析已安装 DSH 的宿主模块；在 Windows Desktop 上使用 DSH 自带的 Electron 以 Node 模式运行，具体命令见[插件说明的包结构与开发章节](./question-enhancer/README.md#包结构与开发)。

每个插件目录都是自包含的 npm 包：`index.js` 为 Host 入口，`client.js` 为 Client bundle，`lib/core.js` 为共用规则，`package.json` 的 `files` 列出了随包分发的文件。根目录的 [.gitignore](./.gitignore) 排除了依赖、构建与测试产物、日志、本地环境变量、诊断输出以及编辑器/系统临时文件；新增插件时请保持各插件目录自包含。

## 许可

本项目采用 [MIT License](./LICENSE)。
