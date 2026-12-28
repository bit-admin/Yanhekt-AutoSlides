<div align="center">

  <img src="docs/icon.png" width="120" />

  # AutoSlides Web

  **浏览器里的延河课堂客户端｜免安装｜边看边提取幻灯片｜导出 PDF｜管理延河课堂笔记**

  <p>
    <img src="https://img.shields.io/badge/Cloudflare%20Workers-F38020?style=for-the-badge&logo=cloudflare&logoColor=white" alt="Cloudflare Workers">
    <img src="https://img.shields.io/badge/Vue.js-35495E?style=for-the-badge&logo=vue.js&logoColor=4FC08D" alt="Vue.js">
    <img src="https://img.shields.io/badge/TypeScript-007ACC?style=for-the-badge&logo=typescript&logoColor=white" alt="TypeScript">
  </p>

  <p>
    <a href="https://www.yanhekt.org">🌐 在线使用</a> •
    <a href="https://www.yanhekt.org/vpn">🏫 WebVPN 版</a> •
    <a href="https://www.yanhekt.org/demo/">🎮 在线演示</a> •
    <a href="#-界面导览">🧭 界面导览</a> •
    <a href="../README.md">💻 桌面版</a>
  </p>

</div>

---

> [!CAUTION]
> **Disclaimer**: This tool is intended strictly for personal study; users assume full legal responsibility for ensuring their usage complies with all applicable copyright laws and platform regulations. Terms and Conditions apply.
> <br> **免责声明**：本工具严格仅供个人学习之用；用户须自行承担全部法律责任，确保其使用符合所有适用的版权法及平台规例。受条款及细则约束。
>
> <p align="center"><a href="https://www.yanhekt.org/terms">Read full Terms and Conditions / 按此查阅完整条款及细则</a></p>
>
> This tool is NOT an official application of, and is NOT affiliated with, associated with, endorsed by, or in any way connected to Beijing Institute of Technology (BIT), or any of their subsidiaries or affiliates. All product and company names are trademarks™ or registered® trademarks of their respective holders.
> <br> 本工具**并非**北京理工大学（BIT）的官方应用程式，亦与其或其任何附属机构或关联方无任何关联、联系、获其认可或以任何方式相关。所有产品及公司名称均为其各自持有人的商标™或注册®商标。

## ✨ 这是什么

AutoSlides Web 是 [AutoSlides 桌面版](../README.md) 的浏览器版本，运行在 [www.yanhekt.org](https://www.yanhekt.org) 👈 打开网页就能用：浏览与播放延河课堂的直播和录播，一边看一边把幻灯片提取出来，也能直接使用延河 2.0 的服务端幻灯片与课堂转写，导出 PDF / ZIP，也可以在独立的笔记工作区管理延河课堂笔记。手机、平板、电脑都可以，不需要安装任何东西。

幻灯片的提取、去重和 AI 过滤全部在你自己的浏览器里完成，提取结果保存在浏览器的本地数据库（IndexedDB）中，不会上传到本站服务器。

> [!NOTE]
> 录播由本站完成延河课堂的 URL 签名并中继播放。本站部署在 Cloudflare，录播从北京经香港节点传到你接入的城市；在 `连接检查` 页面可以看到你的连接走了哪条路。

- 检查网络连接：[www.yanhekt.org/connection](https://www.yanhekt.org/connection) 👈
- 静态演示：[www.yanhekt.org/demo/](https://www.yanhekt.org/demo/) 👈
- WebVPN 版：[www.yanhekt.org/vpn](https://www.yanhekt.org/vpn) 👈

## 🚀 开始使用

打开 [www.yanhekt.org](https://www.yanhekt.org) 后点击右上角头像进入 `登录` 页。一次登录可以同时连接延河课堂和延河 2.0，也可以只用延河课堂。有两种方式：

1. **使用密码登录** — 输入学号与统一身份认证密码。若学校要求短信验证，页面会接着让你输入 6 位验证码。账号密码只用于向学校统一身份认证发起登录，本站服务器不保存。勾选 `保持登录` 后，浏览器里会保存一份只有服务器能解开的加密副本（30 天有效），登录失效时用它自动续期。
2. **使用 Token 登录** — 把页面上的按钮拖到浏览器书签栏，在 `www.yanhekt.cn` 点击该书签，即可把登录状态带回本站；如果同时登录着 `aita.yanhekt.cn`，延河 2.0 的登录也会一起带回。适合密码登录不可用（如需要图形验证码）的情况。

没有连上延河 2.0 时，随时可以在账号菜单里选择 `登录延河 2.0` 补上。下文的服务端幻灯片、课堂转写、往期课程与收藏同步都需要它。

<p align="center">
  <img src="docs/login.png" width="70%" alt="登录页" />
</p>

<br>

### WebVPN 版

[www.yanhekt.org/vpn](https://www.yanhekt.org/vpn) 👈 会在学校 WebVPN 中打开本站，用法与网页版基本相同，区别如下：

- **登录**：除上面两种方式外，还可以选择 `使用 WebVPN 的登录继续`，直接沿用你在 WebVPN 中的登录状态，不需要再输入密码或短信验证码。
- **录播**：优先通过 WebVPN 从延河 2.0 播放；延河 2.0 没有这节课或播放失败时，自动改用本站中继。
- **AI 过滤**：只能使用内置 AI 服务，不支持自定义服务。
- **笔记**：不提供笔记工作区。

两边的本地数据互不相通：保存在浏览器里的幻灯片和设置不会互相同步。

## 🧭 界面导览

左侧是导航栏（手机上折叠为底部标签栏）：`主页`、`直播课程`、`录播课程`、`订阅`、`搜索`，以及独立的 `幻灯片` 和 `笔记` 工作区。

### 主页

登录后的落地页：正在直播的课程、你的课程，以及保存过的搜索。点击任意课程卡片即可进入课程或直接开始播放。

<p align="center">
  <img src="docs/home.png" width="70%" alt="主页" />
</p>

<br>

### 直播课程 / 录播课程 / 订阅

`直播课程` 是你的课程中正在进行和即将开始的直播；`录播课程` 是你选过的课程，登录延河 2.0 后还会补齐以往学期的课程；`订阅` 是你订阅的课程，与延河课堂的订阅、延河 2.0 的收藏保持同步。三个页面共用同一套课程卡片。全校课程请用 `搜索`。

<p align="center">
  <img src="docs/live.png" width="49%" alt="直播课程" />
  <img src="docs/recorded.png" width="49%" alt="录播课程" />
</p>

<p align="center">
  <img src="docs/subscriptions.png" width="70%" alt="订阅" />
</p>

<br>

### 搜索

按课程名、教师或课程号搜索全校课程，可限定学期或搜索全部学期。搜索词可以保存下来，之后在主页一键回到同一份结果。

<p align="center">
  <img src="docs/search.png" width="70%" alt="搜索" />
</p>

<br>

### 课程与节次

进入一门录播课程后，左侧是本学期的全部节次，右侧是课程信息。点击任意节次开始播放。

<p align="center">
  <img src="docs/course.png" width="70%" alt="课程节次列表" />
</p>

<br>

### 播放器

支持 `双流`（同屏播放屏幕录像与摄像机画面）、`屏幕录像`、`摄像机画面` 三种模式，可切换音频来源、调整倍速，并进入影院模式隐藏页面框架。录播课程如果有延河 2.0 的服务端幻灯片，播放器里会出现章节条，点击即可跳转到对应幻灯片。

<p align="center">
  <img src="docs/player.png" width="70%" alt="录播播放器" />
</p>

<p align="center">
  <img src="docs/player-live.png" width="70%" alt="直播播放器" />
</p>

<br>

### 边看边提取幻灯片

播放器下方的提取面板是本站的核心：打开开关后，浏览器会实时比对视频画面（SSIM），把变化的板书或课件保存成图片，右侧条带会即时显示已捕获的幻灯片。整个过程在本地完成，不需要先下载视频。

后处理会自动去掉重复画面；开启 AI 过滤后，模型还会剔除非幻灯片画面，并把「编辑模式」截图单独归入可恢复的回收分类。

<p align="center">
  <img src="docs/player-extract.png" width="70%" alt="幻灯片提取面板" />
</p>

<br>

### 服务端幻灯片与课堂转写

登录延河 2.0 后，录播课程的提取面板可以在 `幻灯片提取`、`服务端幻灯片` 和 `服务端转写` 之间切换。

`服务端幻灯片` 是延河 2.0 在屏幕录像上识别出的画面，不用播放视频就能看到整节课的内容。点击 `后处理并保存`，它们会存入幻灯片工作区这节课的相册，并经过同样的去重与 AI 过滤。

<p align="center">
  <img src="docs/player-server.png" width="70%" alt="服务端幻灯片" />
</p>

`服务端转写` 是延河 2.0 对课堂语音的识别结果，点击某一行的播放按钮即从那里播放，播放器上的字幕按钮可以把它显示在画面上。转写与录像之间的时间偏移会自动测定，测不出来时可以手动调整。转写由语音识别生成，难免有错字，有些课程也没有。

<p align="center">
  <img src="docs/player-transcript.png" width="70%" alt="服务端转写" />
</p>

<br>

### 幻灯片工作区

提取结果按课程节次归成一个个相册。左侧是相册列表，右侧是这一节课的全部画面：被后处理移除的也留在原处，只是打上原因标记（`重复`、`AI 过滤 – 编辑模式` 等），随时可以恢复。裁剪过的画面会带 `已裁剪` 角标。

<p align="center">
  <img src="docs/slides.png" width="70%" alt="幻灯片相册" />
</p>

切到 `已移除` 只看被过滤掉的画面，并可按原因进一步筛选——这是复查 AI 有没有误判的地方。

<p align="center">
  <img src="docs/slides-removed.png" width="70%" alt="已移除的画面与原因筛选" />
</p>

点击任意画面放大查看，可在此裁剪或删除；选中若干相册后用右上角 `导出` 一次生成 PDF 或 ZIP。

<p align="center">
  <img src="docs/slides-preview.png" width="70%" alt="放大预览" />
</p>

<br>

### 笔记

登录后可在「笔记」中查看和编辑延河课堂笔记，按文件夹整理、搜索或导出为 PDF / Markdown。原有笔记与分组仍保留在延河课堂，所有分组都作为普通文件夹显示。提取幻灯片不会自动创建或更新笔记。

笔记中的延河课堂图片可以生成分享链接，笔记正文不会被分享。手动插入图片会将图片上传到延河课堂的公开存储，请勿上传私密图片。笔记自动保存仍依赖延河课堂的服务；保存失败时，可以在编辑器里重试。

<br>

### 设置

主题与语言、幻灯片提取的自动后处理、以及 AI 过滤的服务来源（内置 / 自定义）。

<p align="center">
  <img src="docs/settings.png" width="45%" alt="设置" />
</p>

<br>

### 应用

介绍 AutoSlides 桌面版并提供各平台安装包下载。桌面版能做的更多：批量下载课程录像、任务队列、本地文件管理与视频压缩。

<p align="center">
  <img src="docs/apps.png" width="70%" alt="应用页" />
</p>

<br>

### 手机端

导航折叠为底部标签栏，播放器、相册与笔记都有独立的移动端布局。

<p align="center">
  <img src="docs/mobile-home.png" width="30%" alt="手机端主页" />
  <img src="docs/mobile-player.png" width="30%" alt="手机端播放器" />
  <img src="docs/mobile-slides.png" width="30%" alt="手机端幻灯片" />
</p>

<br>

## ⚠️ 与桌面版的差异

| | 网页版 | 桌面版 |
|---|---|---|
| 安装 | 不需要 | 需要下载安装包 |
| 幻灯片存放位置 | 浏览器数据库（IndexedDB） | 本地文件夹，可直接用文件管理器打开 |
| 提取方式 | 边看边提取 | 边看边提取 + 任务队列批量处理 |
| 下载课程录像 | 不支持 | 支持，并可自动提取、压缩、按 Emby 规范重命名 |
| 多标签页并行 | 单个播放视图 | 多播放标签页 + 并行任务队列 |
| AI 过滤 | LLM（内置 / 自定义） | 另支持 GitHub Copilot 与本地 ML 分类器 |
| 外部提取器 | 不支持 | 可搭配 AutoSlides Extractor（C++） |
| 雨课堂、网页捕获 | 不支持 | 支持 |

## 🛠 开发

本目录是一个 Cloudflare Worker：`src/` 是 Hono 编写的 API（延河课堂与延河 2.0 代理、统一身份认证登录、录播签名与中继、课程索引 API、分享短链接与 AI 转发），`frontend/` 是 Vue 3 + Vite 前端，构建产物 `dist/` 通过 Worker 的 ASSETS 绑定提供。

```sh
npm install
cp wrangler.example.jsonc wrangler.jsonc   # 填入你自己的自定义域名
npm run cf-typegen                         # 生成 worker-configuration.d.ts
npm run build                              # 构建正式站与 /demo/ 演示站 → dist/
npm run dev                                # wrangler dev，serves dist/：localhost:8787
npm run dev:web                            # vite :5173，把 /api 等代理到 :8787（热重载）
npm run demo                               # 只跑演示站（虚构数据，不发任何 API 请求）
npm run screenshots                        # Playwright 驱动演示站重新生成 docs/*.png
npm run typecheck && npm run typecheck:web && npm test
npm run deploy                             # 构建并发布
```

部署相关的配置：

- `placement.region` — 录播的 `/hls/*` 由本 Worker 签名并拉流，示例配置把它固定在离北京最近的香港（`aws:ap-east-1`）。`npm run build` 会把这个区域写进 `连接检查` 页面，改了之后重新构建。
- `SSO_RESUME_KEY` — Worker 用来加密短信验证过程中那份「未完成的登录状态」的随机字符串（`openssl rand -base64 32` 自行生成），并非任何机构颁发的凭据。留空也能部署，只是需要短信验证的账号会被引导去用 Token 登录。
- `services`（`AI_SERVICE`）— 内置 AI：绑定一个提供 OpenAI 兼容 `POST /v1/chat/completions` 的 Worker，只开放 `POST /api/ai/classify`。浏览器只发送图片（`{ mode, images }`），提示词和请求参数由本 Worker 填写后发给它的 `/v1/chat/completions`，不带 Cookie 和登录 Token；`/api/ai` 下的其他路径返回 404；未绑定时返回 503。
- `d1_databases`（`YANHEKT_DB`，由 [`../indexer`](../indexer) 写入的 `yanhekt-index`）与 `INDEX_TERMS` — 课程索引 API `/api/index/*`；未绑定时返回 503。
- `kv_namespaces`（`SHARE_KV`）— 幻灯片分享短链接 `/api/share/*`；未绑定时返回 503。
- `send_email`（`SUPPORT_MAIL`）与 `SUPPORT_TO`、`SUPPORT_FROM_DOMAIN` — 联系支持 `/api/support*`：已登录用户的消息以邮件发出，发件人为 `<学号>@SUPPORT_FROM_DOMAIN`（需在 Cloudflare Email Sending 中接入该域名），收件人为 `SUPPORT_TO`（需为账号已验证的目标地址），回复地址为 `<学号>@bit.edu.cn`。三者缺一时返回 503。
- `routes` 里的两条路径路由 — 把索引站与分享页所在域名上的 `/api/index/*`、`/api/share/*` 交给本 Worker（这两个站点本身是 [`../share`](../share) 的纯静态 Worker）。不部署 `../share` 就删掉这两条。

录播签名、缓存与观看进度的实现说明见 [`../docs/web.md`](../docs/web.md#recorded-media)。

---

<div align="center">
<p>Copyright © 2026 bit-admin.</p>
<p>
<a href="https://github.com/bit-admin/Yanhekt-AutoSlides">GitHub</a> •
<a href="mailto:info@yanhekt.org">Email</a> •
<a href="https://www.yanhekt.org/docs">Docs</a>
</p>
</div>
