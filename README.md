# CodexHost Enhancements · CodexHost 增强

为通过 [CodexHost](https://github.com/BytePioneer-AI/codex-host) 启动的 ChatGPT 桌面端提供模型预设、推荐提示词、备选回答和会话标题增强，适用于已配置自定义模型服务商的用户

[安装包与更新](https://github.com/JaxsonWang/codexhost-enhancements/releases) · [更新记录](CHANGELOG.md) · [反馈问题](https://github.com/JaxsonWang/codexhost-enhancements/issues) · [MIT 许可](LICENSE)

这是非官方桌面插件，仅在 Codex Desktop 中运行，不支持 CodexHost Web 或手机浏览器，安装后沿用客户端现有的会话、模型和账号配置，无需另配 API Key

## 安装和更新

1. 在 [Releases](https://github.com/JaxsonWang/codexhost-enhancements/releases) 下载名为 `codexhost-enhancements-v版本号.zip` 的安装包，保留压缩格式
2. 通过 CodexHost 打开 ChatGPT，进入 CodexHost 设置 → 插件中心 → 导入插件 → 本地 .zip
3. 选择安装包，确认「CodexHost 增强」已启用，再打开使用自定义服务商的普通项目会话

也可以在插件中心选择「GitHub」，填写 `https://github.com/JaxsonWang/codexhost-enhancements`，仓库根目录包含构建好的入口文件

- 已安装「桌面增强」0.2.0 的用户可直接更新，插件 ID 仍为 `desktop-enhancements`
- 使用早期单功能版「推荐提示词」(`composer-predictions`) 的用户，请先将它停用，不要同时用 ChatGPTHooks 接管推荐服务
- 在插件中心停用或卸载可恢复原服务，已由客户端缓存的建议可能保留到切换会话

## 使用

| 功能 | 在哪里使用 | 生效条件 |
| --- | --- | --- |
| 模型预设 | 点击输入框下方的模型名称，选择「默认 · 推荐模型集」或「重置为默认」 | 本地会话，客户端已下发可用预设，手动指定模型时只显示该模型支持的强度 |
| 推荐提示词 | 回答结束后留空输入框，按 **Tab** 把建议填入草稿，确认后手动发送 | 原版推荐设置和服务端开关已开启，计划模式、模型不受支持或目录与会话的服务商不一致时跳过 |
| 手动备选回答 | 点击最新完整回答下的「生成备选回答」，在原文下方展开对照 | 使用该轮模型，服务端须支持 `thread/sample`，生成结果以纯文本显示 |
| 自动备选回答 | 回答下方出现「备选回答 · 模型名」时点击展开 | 原版已配置主模型与备选模型的映射，且当前服务商的目录包含两个模型 |
| 会话标题增强 | 新建本地会话，在第一条消息中放入一个可预览的 HTTPS 链接 | 自动命名时可使用网页预览，读取失败时沿用普通标题生成流程，不改写历史标题 |

## 数据与费用

- 推荐提示词会把最近一轮的用户文字和回答交给当前模型服务商，备选回答会使用原会话上下文，两者都可能额外消耗模型额度，包括自动触发的请求
- 标题增强会调用客户端的链接预览功能，网页摘要可能进入标题生成请求，请避免用包含临时凭据或敏感参数的链接进行测试
- 插件不持久化备选回答，新一轮开始、账号变更、主机断开或停用插件时会清理相应结果
- 插件不改写 `config.toml`、密钥或请求地址，不启动后台进程，它依赖桌面端内部接口，客户端升级后可能需要适配

## 常见问题

**已启用，但没有推荐或备选按钮**

先确认会话已经完成一轮普通回答，原版 `openai` 服务商使用客户端自身的推荐逻辑，自动化任务、子会话、临时会话或正在生成的轮次可能不支持备选，只有手动按钮时，可先确认原版是否提供自动备选模型映射

**更新后某个功能失效**

请在 [Issues](https://github.com/JaxsonWang/codexhost-enhancements/issues) 附上操作系统、CodexHost、ChatGPT 和插件版本，以及复现步骤、预期与实际结果，请移除会话正文、访问令牌、配对链接和私有地址

## 开发

使用 Node.js 24 和 npm，在仓库根目录运行

```sh
npm ci
npm run build
npm run package
```

`npm run build` 将源码打包为根目录的 `desktop.js`，请提交同步生成的脚本，方便直接从 GitHub 导入，使用者无需安装 Node.js 或开发依赖

`npm run check` 校验清单、构建产物与源码的一致性，并运行离线测试，`npm run package` 通过检查后在 `dist/` 生成安装包和 SHA-256 校验文件

| 路径 | 职责 |
| --- | --- |
| `src/index.js` | 插件激活、冲突检测与停用 |
| `src/runtime/` | 桌面服务定位、主机订阅、RPC 资源释放及内容过滤 |
| `src/composer/` | 原版接口识别、模型预设及标题预览 |
| `src/predictions/` | 推荐请求、生成与结果校验 |
| `src/alternatives/` | 备选回答生成、缓存和界面 |
| `test/`、`scripts/` | 回归测试、构建和打包 |

发布前的客户端验证步骤见 [发布检查](RELEASING.md)

## 作者与许可

由 [JaxsonWang](https://github.com/JaxsonWang) 维护，部分适配逻辑源自 [ChatGPTHooks](https://github.com/JaxsonWang/ChatGPTHooks)，按 [MIT License](LICENSE) 发布
