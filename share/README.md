<div align="center">

  <img src="docs/icon.png" width="120" />

  # AutoSlides Index

  **幻灯片分享页｜一条链接分享整套幻灯片｜延河课堂课程索引**

  <p>
    <img src="https://img.shields.io/badge/Cloudflare%20Workers-F38020?style=for-the-badge&logo=cloudflare&logoColor=white" alt="Cloudflare Workers">
    <img src="https://img.shields.io/badge/React-20232A?style=for-the-badge&logo=react&logoColor=61DAFB" alt="React">
    <img src="https://img.shields.io/badge/TypeScript-007ACC?style=for-the-badge&logo=typescript&logoColor=white" alt="TypeScript">
  </p>

  <p>
    <a href="https://share.ruc.edu.kg">🌐 在线使用</a> •
    <a href="https://share.ruc.edu.kg/demo/v1/">🎮 在线演示</a> •
    <a href="#-完整流程">🧭 完整流程</a> •
    <a href="../README.md">💻 桌面版</a>
  </p>

</div>

---

> [!CAUTION]
> **Disclaimer**: This tool is intended strictly for personal study; users assume full legal responsibility for ensuring their usage complies with all applicable copyright laws and platform regulations. Terms and Conditions apply.
> <br> **免责声明**：本工具严格仅供个人学习之用；用户须自行承担全部法律责任，确保其使用符合所有适用的版权法及平台规例。受条款及细则约束。
>
> <p align="center"><a href="https://learn.ruc.edu.kg/terms">Read full Terms and Conditions / 按此查阅完整条款及细则</a></p>
>
> This tool is NOT an official application of, and is NOT affiliated with, associated with, endorsed by, or in any way connected to Beijing Institute of Technology (BIT), or any of their subsidiaries or affiliates. All product and company names are trademarks™ or registered® trademarks of their respective holders.
> <br> 本工具**并非**北京理工大学（BIT）的官方应用程式，亦与其或其任何附属机构或关联方无任何关联、联系、获其认可或以任何方式相关。所有产品及公司名称均为其各自持有人的商标™或注册®商标。

## ✨ 这是什么

[share.ruc.edu.kg](https://share.ruc.edu.kg) 与 [search.ruc.edu.kg](https://search.ruc.edu.kg) 👈 是 [AutoSlides](../README.md) 的分享端与课程索引站：

- **幻灯片分享页**（`/v1/…`）——把一条链接里的整套课件排成一页长文档，可以整包下载、存成 PDF，也可以下载幻灯片时间轴。打开不需要登录。
- **课程索引**（`search.ruc.edu.kg`）——按课程名、教师、课程唯一编码查找延河课堂的历年课程，数据来自 [`indexer/`](../indexer/) 爬取的课程目录。接口说明：[`docs/index-api.md`](../docs/index-api.md)。

<p align="center">
  <img src="docs/viewer.png" width="80%" alt="幻灯片分享页" />
</p>

<br>

## 🛠 开发

本目录是两个 React + Vite 静态前端：根路径 `/` 的课程索引站（`site/`），和 `/v1/` 的幻灯片分享页。它们由一个没有代码的 Cloudflare Worker（只有静态资源）同时挂在分享域名与索引域名上，每个请求都是静态资源请求。两者的接口都在 [`../web`](../web) 的 Worker 里：它的 wrangler 配置把分享域名的 `/api/share/*`（短链接与课程元数据）和索引域名的 `/api/index/*`（读取 D1 `yanhekt-index` 的课程索引接口，见 [`docs/index-api.md`](../docs/index-api.md)）交给自己，所以前端都是同源请求，浏览器不直接请求延河课堂。`/search`、`/course/{id}` 等路径由静态资源层的单页应用回退返回索引站页面；`public/_redirects` 把 `/v1/s/<id>` 改写到分享页。

```sh
npm install
cp wrangler.example.jsonc wrangler.jsonc   # 填入你自己的两个自定义域名
npm run build        # 构建 dist/（索引站）、dist/v1（分享页）与 dist/demo/v1（演示站）
npm run dev          # vite dev，只跑分享页
npm run dev:site     # vite dev，只跑索引站；/api 转发到本地 ../web 的 wrangler dev（8787），或 INDEX_API=…
npm run demo         # vite dev，只跑分享页演示站
npm run preview      # wrangler dev：只有静态资源
npm run screenshots  # Playwright 驱动演示站重新生成 docs/viewer.png（需要 magick）
npm run typecheck && npm test
npm run deploy       # 构建并发布
```

KV 短链接与 D1 课程索引都绑定在 `../web` 上，部署说明见 [`../web/README.md`](../web/README.md)。

---

<div align="center">
<p>Copyright © 2026 bit-admin.</p>
<p>
<a href="https://github.com/bit-admin/Yanhekt-AutoSlides">GitHub</a> •
<a href="mailto:info@ruc.edu.kg">Email</a> •
<a href="https://it.ruc.edu.kg/docs">Docs</a>
</p>
</div>
