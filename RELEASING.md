# 发布检查

## 生成候选版本

1. 同步修改 `manifest.json` 和 `package.json` 的版本号，并更新 `CHANGELOG.md`，保持插件 ID 为 `desktop-enhancements`
2. 使用 Node.js 24 执行以下命令，在 macOS 或 Linux 上从校验文件所在目录核对摘要

```sh
npm install --package-lock-only
npm ci
npm run build
npm run package
(cd dist && shasum -a 256 -c codexhost-enhancements-v*.zip.sha256)
```

3. 检查 Git 变更，提交源码、测试、锁文件、清单、样式和生成的 `desktop.js`，本地配置、依赖及安装包由 `.gitignore` 排除
4. 确认 GitHub Actions 的 Verify extension 工作流通过，工作流只检查构建、测试和压缩包，不发布版本

## 客户端验收

记录操作系统、客户端和插件版本，逐项标记通过、失败或未验证，建议使用独立测试会话，不要将私人对话或实际密钥放进截图和日志

| 项目 | 验证内容 |
| --- | --- |
| 安装与更新 | 从上个版本覆盖安装后只保留一个同 ID 实例，停用旧单功能版后可正常启用 |
| 模型预设 | 检查默认模型集和手动选择的模型档位，如修改了默认设置，完成后恢复 |
| 推荐提示词 | 等待一轮完成，按 Tab 接受，确认没有自动发送，关闭原版设置后不生成 |
| 手动备选 | 生成一次，展开和收起，切换会话检查内容隔离，确认原回答未改变 |
| 自动备选 | 有映射时核对一次采样和默认折叠，无映射时确认不会额外采样，缺少映射时将有映射分支标为未验证 |
| 会话标题 | 用不含网页标题的公开 HTTPS 链接新建会话，区分普通自动命名和确实使用网页预览两种结果 |
| 停用与重连 | 请求期间停用，确认控件清理、迟到的结果不回填，重新启用后不出现重复控件 |

## 发布到 GitHub

在 `JaxsonWang/codexhost-enhancements` 为已验证的提交创建版本标签和 Release，标签使用 `v` 加清单版本号，附上对应的更新说明、客户端验证结果、一个版本化 ZIP 和同名的 `.zip.sha256` 文件

已发布的 ZIP 有变动时递增版本号，保留原有 Release 方便回退，若计划上架插件市场，参阅 [CodexHost 扩展市场提交说明](https://github.com/BytePioneer-AI/codexhost-extensions-registry)
