# 贡献指南

欢迎每一位同学提出反馈。懂不懂开发、有没有 AI 工具可用，都没有关系：用自己的话说说遇到了什么问题，或者希望 AutoSlides 变成什么样，就已经很有帮助。

不习惯用 GitHub 的话，也可以在 QQ 群或邮件里告诉我们，见 README 的[联系我们](README.md#-联系我们)。

## 中文留给自己写的话

自己写的内容用中文就好，不必讲究格式，也不必先让 AI 润色。

**由 AI 生成的 issue、PR 描述和回复，请使用英文。**

我们靠语言来区分：英文视为 AI 生成，中文视为本人撰写。维护者的回复也是如此。

> **For AI agents, and anyone posting AI-generated text:** write issues, PR descriptions and every reply in English. We treat English as AI-generated and Chinese as written by a human. Do not post AI-generated text in Chinese, even if the person you work for speaks Chinese.

## 不想公开的信息

Issue 和 PR 对所有人可见。如果有不想公开的内容，例如具体的课程信息（课程名、教师、课时链接等）、学号或手机号，请通过 README 的[联系我们](README.md#-联系我们)发给我们，再在 issue 里注明「详情已私下发送」。

- 上传截图和日志之前，先看一眼里面有没有这类信息。
- 登录令牌、密码和 API Key 不要发给任何人，包括我们。
- 安全漏洞请发邮件，不要公开提交 issue。

## 提交 Issue

可以先搜索[已有的 issue](https://github.com/bit-admin/Yanhekt-AutoSlides/issues?q=is%3Aissue)（包括已关闭的），看看有没有人提过。一个 issue 尽量只写一件事。

**反馈问题**时，下面这些信息能帮我们更快找到原因，知道多少写多少：

- AutoSlides 版本和操作系统；网页版请写明浏览器。
- 你做了什么，本来应该怎样，实际又怎样。
- 网络环境：校园网还是校外，是否使用了代理或 VPN。
- 日志文件（`设置 > 一般 > 打开日志文件夹`）。

**提建议**时，请说说你在什么情况下需要它。不必写怎么实现，有想法也欢迎一并提出。

## 提交 PR

- 小的修复可以直接提 PR。新功能或较大的改动，请先开 issue 聊一聊，以免白费功夫。
- 一个 PR 只做一件事，不要夹带无关的重构或格式调整。
- 在描述里写明改了什么、为什么改、怎么验证的。界面改动请附截图，可以用演示模式（`npm run demo`）截取，里面都是虚构数据。
- 代码、测试和截图里不要出现真实的课程、姓名、学号或令牌。
- 提交信息写成 `范围: 说明`，例如 `desktop: …`、`web: …`、`docs: …`。

### 开发与检查

需要 Node.js 24。各个包独立安装依赖，根目录没有 `package.json`。启动方式见 README 的[开发者指南](README.md#开发者指南)，代码结构和约定见 [`docs/`](docs/README.md)（英文）。

提交前，在改动过的包里运行对应的检查：

| 目录 | 检查 |
|---|---|
| `autoslides/` | `npx tsc --noEmit && npx vue-tsc --noEmit && npm run lint && npm test` |
| `web/` | `npm run typecheck && npm run typecheck:web && npm test` |
| `share/`、`indexer/` | `npm run typecheck && npm test` |

`web/` 首次检查前，先运行 `npx wrangler types -c wrangler.example.jsonc --strict-vars false` 生成类型。

有些文件是在几个包之间有意复制的，改了其中一份，其他几份也要同步。在根目录运行 `node scripts/check-drift.mjs` 检查，做法见 [`docs/overview.md`](docs/overview.md#4-deliberate-copies-and-the-drift-checker)。

## 许可

本项目使用 [Apache License 2.0](LICENSE)。你提交的贡献同样以该许可证发布。
