<div align="center">

  <p><img src="docs/images/icon.png" width="120" height="120" alt="AutoSlides icon" /></p>

  <h1>AutoSlides</h1>

  <p><strong>北京理工大学延河课堂第三方客户端｜自动提取幻灯片｜下载课程录像｜观看全校课程</strong></p>

  <p>
    <a href="https://github.com/YDX-2147483647/best-of-bits"><img src="https://img.shields.io/endpoint?url=https://raw.githubusercontent.com/YDX-2147483647/best-of-bits/main/config/badge/v1.json" alt="best of BITs" /></a>
    <a href="https://github.com/bit-admin/Yanhekt-AutoSlides/releases"><img src="https://img.shields.io/github/downloads/bit-admin/Yanhekt-AutoSlides/total?color=orange&logo=docusign" alt="Downloads" /></a>
    <a href="https://github.com/bit-admin/Yanhekt-AutoSlides/releases/latest"><img src="https://img.shields.io/github/v/release/bit-admin/Yanhekt-AutoSlides?color=blue" alt="Version" /></a>
    <img src="https://img.shields.io/badge/platform-win%20%7C%20mac%20%7C%20linux-lightgrey?color=green" alt="Platforms: Windows, macOS, Linux" />
  </p>

  <p>
    <img src="https://img.shields.io/badge/Electron-191970?style=for-the-badge&logo=Electron&logoColor=white" alt="Electron" />
    <img src="https://img.shields.io/badge/Vue.js-35495E?style=for-the-badge&logo=vue.js&logoColor=4FC08D" alt="Vue.js" />
    <img src="https://img.shields.io/badge/TypeScript-007ACC?style=for-the-badge&logo=typescript&logoColor=white" alt="TypeScript" />
  </p>

  <p>
    <a href="https://github.com/bit-admin/Yanhekt-AutoSlides/releases/latest">下载桌面版</a> ·
    <a href="https://learn.ruc.edu.kg">网页版</a> ·
    <a href="#-快速开始">快速开始</a> ·
    <a href="#-功能特性">功能特性</a> ·
    <a href="#-架构设计">架构设计</a> ·
    <a href="#-联系我们">联系我们</a>
  </p>

</div>

---

> [!CAUTION]
> **Disclaimer**: AutoSlides is for personal, non-commercial study of materials you are entitled to access. Lecture recordings, slides, and other course materials remain the property of their authors, Beijing Institute of Technology, or other rights holders. **Do not redistribute, post, or sell them without permission**; doing so may infringe copyright and lead to legal liability, which you bear alone. The developer has taken reasonable efforts to remind users of this, including copyright notices in exported files. The software is provided "as is", without warranty. Use of AutoSlides is subject to the Terms and Conditions.
> <br> **免责声明**：AutoSlides 仅供用户就其有权访问的材料作个人、非商业的学习之用。课堂录像、幻灯片及其他课程资料仍属其作者、北京理工大学或其他权利人所有。**未经许可，请勿再分发、公开发布或出售**；此等行为可能侵犯版权并引致法律责任，概由用户自行承担。开发者已采取合理措施作出提醒，包括在导出文件中加入版权提示。本软件按「现状」提供，不附带任何保证。使用 AutoSlides 须受条款及细则约束。
>
> <p align="center"><a href="https://learn.ruc.edu.kg/terms">Terms and Conditions / 条款及细则</a> · <a href="https://learn.ruc.edu.kg/copyright">Copyright Notice / 版权声明</a></p>
>
> This tool is NOT an official application of, and is NOT affiliated with, endorsed by, or in any way connected to Beijing Institute of Technology (BIT) or Yanhe Classroom. All product and company names are trademarks™ or registered® trademarks of their respective holders.
> <br> 本工具**并非**北京理工大学（BIT）或延河课堂的官方应用程式，亦与其无任何关联、获其认可或以任何方式相关。所有产品及公司名称均为其各自持有人的商标™或注册®商标。

## ✨ 功能特性

- 延河课堂直播、录播播放；课程录像、麦克风音频下载；延河 2.0 服务端幻灯片与转写文字稿、字幕下载。
- 索引全校课程信息；支持过往学期课程搜索和播放，个人课程和订阅课程全平台同步；统一身份认证一键登录延河课堂及延河 2.0。
- 针对校园网优化；录播 16 倍速流畅播放；有线校园网下载峰值快至 120MB/s<sup>1</sup>。
- 自动提取幻灯片；过滤重复页面、非幻灯片画面、自动裁剪；审查提取结果、幻灯片云端分享。
- 管理本地录像、双流同步播放；幻灯片时间轴跳转、显示字幕；幻灯片视频极限压缩。
- 记录随堂笔记、幻灯片自动追加至 Obsidian 或 Notion。
- 支持命令行和 AI 智能体技能。
- 另有 `网页版` 支持移动设备使用<sup>2</sup>。

<table>
  <tr>
    <td width="50%" align="center"><img src="docs/images/home.png" alt="AutoSlides 桌面版主页" /></td>
    <td width="48%" align="center"><img src="docs/images/home-web.png" alt="AutoSlides 网页版主页" /></td>
  </tr>
  <tr>
    <td align="center"><b>桌面版</b></td>
    <td align="center"><b>网页版</b></td>
  </tr>
</table>

<sup>1</sup> 以有线方式连接到校园网时，下载峰值速率可达 120MB/s；在 Wi-Fi 下速率较慢。

<sup>2</sup> 网页版直连延河课堂直播服务器，并通过中继服务器提供录播视频播放支持；录播播放速率可能受限。

### 相关项目

<table>
  <thead>
    <tr>
      <th width="120">项目 / 类别</th>
      <th width="190">仓库 / 文档</th>
      <th>描述</th>
    </tr>
  </thead>
  <tbody>
    <tr>
      <td>
        <a href="https://learn.ruc.edu.kg">网页版</a> 👈
      </td>
      <td>
        <a href="web/README.md">web/README.md</a>
      </td>
      <td>
        浏览器里的 AutoSlides：免安装，边看边提取幻灯片，导出 PDF / ZIP，支持延河 2.0 的服务端幻灯片与字幕；手机与平板同样可用。查看<a href="https://learn.ruc.edu.kg/demo/">在线演示</a> 👈。
      </td>
    </tr>
    <tr>
      <td>
        <a href="https://share.ruc.edu.kg">公共索引</a> 👈
      </td>
      <td>
        <a href="share/README.md">share/README.md</a>
      </td>
      <td>
        AutoSlides 的分享端：把整套课件做成一条链接分享出去；公共索引可按课程名、老师或课程号查找延河课堂的课程与课节，并在 AutoSlides 中直接打开。查看<a href="https://share.ruc.edu.kg/demo/">在线演示</a> 👈。
      </td>
    </tr>
    <tr>
      <td>
        <a href="https://relay.ruc.edu.kg">公共中继</a> 👈
      </td>
      <td>
        <a href="relay/README.md">relay/README.md</a>
      </td>
      <td>
        录播视频中继：把延河课堂的签名防盗链处理为任何 HLS 播放器都能播的地址，网页版的录播播放经由它完成。只对校园网开放，在此<a href="https://relay.ruc.edu.kg">检查网络连接</a> 👈。
      </td>
    </tr>
    <tr>
      <td>提取器工具</td>
      <td>
        <a href="https://github.com/bit-admin/AutoSlides-Extractor">bit&#8209;admin/AutoSlides-Extractor</a>
      </td>
      <td>
        从下载的屏幕录制中提取幻灯片；处理一节课的视频用时快至 10 秒；支持 GPU 加速；使用 C++ 构建；使用与 <code>AutoSlides</code> 相同的图像处理算法及基于 <code>MobileNetV4</code> 的机器学习模型。
      </td>
    </tr>
  </tbody>
</table>

---

## 🚀 快速开始

### 1. 下载

- 前往 [release 页面](https://github.com/bit-admin/Yanhekt-AutoSlides/releases) 👈 下载适用于你平台的安装程序（macOS 用户下载 `DMG` 文件；Windows 用户下载 `EXE` 文件；Linux 用户下载 `AppImage` 或 `deb` 文件）。

### 2. 安装 AutoSlides
   - **macOS**：打开 `.dmg` 安装包，将应用图标拖动到 `Applications` 文件夹。
      - 打开“终端”：按 `Command (⌘) + 空格` 打开聚焦搜索，输入“终端”（或 `Terminal`）后按回车；也可以在 `访达 > 应用程序 > 实用工具` 中找到“终端”。
      - 将以下命令粘贴到终端中，按回车运行：
        ```shell
        sudo xattr -dr com.apple.quarantine /Applications/AutoSlides.app
        ```
      - 终端提示 `Password:` 时，输入你的 Mac 登录密码并按回车。**输入密码时屏幕上不会显示任何字符（也没有星号）**，这是正常现象，输完直接按回车即可。
      - 命令执行完成后，即可在 `Applications` 或启动台中打开 AutoSlides。
      - 不想使用终端？也可以先双击打开 AutoSlides，看到“Apple 无法验证…”的提示后点击 `完成`，再前往 `系统设置 > 隐私与安全性`，在“安全性”部分点击 `仍要打开`，按提示输入密码或使用触控 ID 确认即可。

> [!IMPORTANT]
> - macOS 会将从网络下载的应用程序标记为“隔离”以确保安全。
> - AutoSlides 未使用 Apple 开发者证书签名，因此需要运行上面的命令删除隔离属性，或在系统设置中点击 `仍要打开`，应用程序才能正常打开。
> - 应用为 ad-hoc 签名，钥匙串的访问授权与该签名绑定。更新后原先的授权不再适用，macOS 可能会再次询问是否允许 AutoSlides 读取钥匙串；请点击“始终允许”并输入 Mac 登录密码。

   - **Windows**：运行 `.exe` 安装程序，并按照安装向导操作。

   - **Linux**：
     - **AppImage**：下载 `.AppImage` 文件，添加执行权限后直接运行：
       ```bash
       chmod +x AutoSlides-*.AppImage
       ./AutoSlides-*.AppImage
       ```
     - **Deb 包**（Debian/Ubuntu）：
       ```bash
       sudo apt install ./autoslides-*.deb
       ```

### 3. （可选）安装 [AutoSlides Extractor](https://github.com/bit-admin/AutoSlides-Extractor) 👈

`AutoSlides Extractor` 是一个独立的 C++ 应用程序，它在本地视频文件上提取幻灯片，并支持硬件加速，比在播放过程中实时捕获更快，适合需要快速、批量获取课程幻灯片的情况。`AutoSlides` 主应用可在每个屏幕录制下载完成后自动调用它提取幻灯片。

1. 在 `设置 > 下载与播放 > 下载完成后自动提取` 中点击 `安装 Helper…`，应用会下载并维护一个精简版的 `AutoSlides Extractor Helper`；已安装的 `AutoSlides Extractor` 应用也会被自动识别。
2. 状态显示 `Ready` 及版本号后，勾选 `下载完成后自动使用 C++ 提取器提取幻灯片`；也可以点击 `浏览` 手动指定可执行文件的位置。

<p align="center">
  <img src="docs/images/extractor-install.png" width="60%" alt="安装 AutoSlides Extractor" />
</p>

> [!TIP]
> 这一步是可选的，`AutoSlides` 主应用并不依赖 `AutoSlides Extractor`。你可以正常使用所有基于在线视频播放的幻灯片提取功能。惟 `下载完成后自动使用 C++ 提取器提取幻灯片` 功能需要额外安装提取器。
>
> **两个工具组合使用速度更快**：使用 `AutoSlides` 下载一节 95 分钟课程的屏幕录制视频在校园网内用时约 10 秒；使用 `AutoSlides Extractor` 处理该视频（I-frame 间隔 2 秒）在 M4 Mac mini 上用时约 10 秒。

### 4. 首次启动向导

首次启动时，应用会先显示一页使用须知（版权提醒、与北京理工大学及延河课堂无关联等，底部可查看条款、版权与披露文件），点击 `同意并继续` 后进入简短的引导向导；也可以点 `跳过设置`。这些选项之后都可以在 `设置` 中随时修改。

<p align="center">
  <img src="docs/images/onboarding-welcome.png" width="48%" alt="使用须知" />
</p>

向导共六步：

1. **输出目录**：幻灯片、下载与导出文件的保存位置。
2. **连接模式**：`自动`（能访问校园内网时走内网，否则走外网）、`内网模式` 或 `外网模式`。默认情况下，延河课堂与统一身份认证绕过代理，其他服务使用系统代理。
3. **音频模式**：直播 / 录播是否静音，以及有教室麦克风录音时是否默认使用。
4. **AI 过滤**：可选使用 GitHub 登录，以 GitHub Copilot 过滤非幻灯片画面。
5. **课程同步**：是否通过延河课堂笔记同步课程列表（见 [C. 基础设置](#c-基础设置)）。
6. **登录延河课堂**：使用统一身份认证账号登录，可勾选 `记住密码` 和 `自动登录`；支持短信验证码。

<p align="center">
  <img src="docs/images/onboarding-output.png" width="32%" alt="输出目录" />
  <img src="docs/images/onboarding-connection.png" width="32%" alt="连接模式" />
  <img src="docs/images/onboarding-audio.png" width="32%" alt="音频模式" />
</p>
<p align="center">
  <img src="docs/images/onboarding-ai.png" width="32%" alt="AI 过滤" />
  <img src="docs/images/onboarding-course-sync.png" width="32%" alt="课程同步" />
  <img src="docs/images/onboarding-signin.png" width="32%" alt="登录" />
</p>

### 5. 使用与设置

#### A. 登录

1. 你可以直接使用北京理工大学统一身份认证账户密码登录。若校园网要求短信二次验证，应用会在登录框内提示输入 6 位验证码。保存的密码会加密存储；开启 `自动登录` 后，会话过期时应用会用保存的密码在后台重新登录。
2. 点击 `浏览器登录` 后，应用会在内置浏览器中打开官方登录界面。登录并跳转到延河课堂页面后，应用会自动获取延河课堂令牌。浏览器登录仍可作为验证码失败或需要图形验证码时的备选。

<p align="center">
  <img src="docs/images/onboarding-signin-sms.png" width="42%" alt="短信验证码" />
  <img src="docs/images/login.png" width="52%" alt="浏览器登录" />
</p>

3. 侧栏底部的用户菜单支持 `切换账号` / `添加账号`，可保存多个学工号并一键切换。
4. 默认开启 `同时登录延河 2.0`：用统一身份认证登录延河课堂时，一并登录延河 2.0，无需再次输入密码或验证码。用户菜单里的 `延河 2.0` 一栏显示登录状态，也可在此单独登录或退出。

<p align="center">
  <img src="docs/images/user-menu-switcher.png" width="48%" alt="切换账号" />
  <img src="docs/images/user-menu-yanhe2.png" width="48%" alt="延河 2.0 账号" />
</p>

<br>

#### B. 界面概览

应用采用三栏布局：左侧为导航边栏，中间为内容区（持久的浏览标签页 + 多个播放标签页），右侧为 `任务` / `下载` / `笔记` 切换面板。工作区页面会自动收起右侧栏。

左侧从上到下是：

- 顶部的 `搜索` 框
- `延河课堂`：`主页`、`直播课程`、`录播课程`
- `延河 2.0`：`日历`、`课程`
- `工作区`：`课程幻灯片`、`课程视频`
- `置顶` 的录播课程
- 开启 `设置 > 扩展 > 显示更多工具` 后出现的 `工具`；底部是 `设置` 和用户菜单

直播与录播可以同时运行；切换页面时，正在播放的视频不会被中断。点击侧栏导航会回到浏览标签页，已打开的播放标签页继续在后台提取。关闭窗口时应用默认继续在后台运行，下载和任务不会中断。

<p align="center">
  <img src="docs/images/home.png" width="70%" alt="主页与工作区" />
</p>

<br>

#### C. 基础设置

所有设置集中在主窗口的 `设置` 页面中。顶部是分段标签：`一般`、`图像处理`、`下载与播放`、`网络`、`AI`、`扩展`。改动不会立刻生效，需点击右下角 `保存`；`取消` 或切走页面会丢弃未保存的更改。

在 `设置 > 一般` 中：

1. 根据需要调整 `输出目录`，默认路径为 `~/Downloads/AutoSlides`（建议设置为独立文件夹）。
2. `连接模式`：`自动` 在能访问校园内网时走内网、否则走外网；在校园网内固定使用时可选 `内网模式`，通常连接更稳定、访问更快。
3. 根据需要调整 `音频模式`，也可以让应用全程静音运行。
4. `任务速度` 为任务队列中录播视频的播放速度。
5. `并行任务数` 控制任务队列同时处理的录播数量；`最大播放标签数` 控制可手动打开的播放标签页上限。

<p align="center">
  <img src="docs/images/settings-general-basics.png" width="42%" alt="一般设置（输出目录、连接与任务）" />
</p>

同一页的 `搜索` 与 `课程同步`：

- `当前学期` 的课程搜索使用延河课堂自己的搜索；`往期学期` 可使用本机课程索引或在线的 AutoSlides 索引。勾选 `保持课程索引最新` 后，应用会每天下载当前学期的索引。
- 延河课堂已不再返回往期学期的课程。`课程同步` 会把你的已选课程和置顶课程保存到延河课堂账号里（添加 `ASenrl` 和 `ASsubs` 两个笔记分组，每门课一条空笔记，请勿重命名），换一台电脑登录也能看到往期课程。

<p align="center">
  <img src="docs/images/settings-search-sync.png" width="42%" alt="一般设置（搜索与课程同步）" />
</p>

在 `设置 > 图像处理` 中可配置幻灯片提取的核心参数：

- `幻灯片检测间隔` 为视频以 1 倍速播放时检测新幻灯片的时间间隔。实际检测间隔会随播放速度自动调整。
- `幻灯片稳定性复核` 启用后需多次检测确认幻灯片稳定，排除动画、视频、轻微移动等内容。此设计基于“演讲者通常将停留在同一幻灯片一段时间进行讲解”的假设。

<p align="center">
  <img src="docs/images/settings-image-basics.png" width="55%" alt="图像处理：检测间隔与稳定性复核" />
</p>

- `自动后处理` 控制是否在幻灯片提取后自动执行排除、过滤等后处理步骤：
  - `观看模式`：每保存一张幻灯片时处理（直播和手动观看录播）。
  - `任务模式`：队列中每个任务完成后再处理。
- `后处理阶段` 默认开启去重、排除列表和 AI 过滤。当 AI 认定画面为处于幻灯片编辑界面时，可：
  - `自动裁剪 AI 过滤 – 编辑`：尝试自动裁剪掉周围的软件界面；若成功则保留为幻灯片；
  - `自动裁剪后重新检查重复`：裁剪完成后再次进行去重处理。

<p align="center">
  <img src="docs/images/settings-postprocess-basics.png" width="55%" alt="图像处理：自动后处理与编辑帧裁剪" />
</p>

> [!TIP]
> 在 `幻灯片稳定性复核` 启用，`检查次数` 为 `2` 且 `幻灯片检测间隔` 为 `2000` 毫秒的情况下，一张幻灯片只有“稳定”显示至少 `6` 秒才会被保存。如果演讲者快速翻动幻灯片，部分显示时长过短的幻灯片在 `幻灯片稳定性复核` 启用时将不会被保存。
>
> 这样设计是因为翻动过快的幻灯片即使在课堂上认真听讲也很难及时记录。如果你认为被跳过的幻灯片非常重要，可以在观看课程视频时手动暂停。

<br>

#### D. AI 设置

1. 在 `设置 > AI` 中配置 AI 服务。图像分类可选择两种运行方式：`LLM` 模式调用云端多模态大语言模型 API，`ML` 模式在本机运行机器学习模型。`LLM` 模式通常更准确，`ML` 模式则更快，并且不依赖外部服务。
2. `LLM` 模式 `内置服务` 在一定期限内提供 `免费模型`。`免费模型` 列表可能会不时进行调整，且**共享服务的可用性视实际负载而定**。你也可以使用 GitHub Copilot 登录，或填写自定义服务的 `API Base URL`、`API Key` 和 `模型名称`。了解更多：[AI 配置及 GitHub 教育优惠文档](https://it.ruc.edu.kg/zh/docs)。

<p align="center">
  <img src="docs/images/settings-ai-service.png" width="60%" alt="AI 服务设置" />
</p>

> [!TIP]
> AI 可能出错。核查 AI 的分类结果。

> [!IMPORTANT]
> The Built-in service is provided by the developer free of charge and on an "as is" basis. We make no warranties, express or implied, regarding the continuity or stability of the service, and we may modify or interrupt the service at any time without prior notice.
> <br> 开发者免费并按“原样”基础提供内置服务。我们不对服务的连续性或稳定性作出任何明示或隐含的保证，并可能随时修改或中断服务，恕不另行通知。

<br>

#### E. 浏览课程

1. 点击 `录播课程` 或 `直播课程` 可进入对应的课程列表。你还可以观看任意正在直播的课程，即便你并未注册该课程。
2. 顶部的 `搜索` 在全校课程中检索，可在 `直播`、`录播` 和 `延河 2.0` 之间切换，并选择学期；也可以直接粘贴课程或课时编号、链接打开。
3. 在 `主页` 的收藏夹中保存你常看课程的关键词，即可一键快速搜索。
4. 在录播节次页可以把课程 `置顶` 到侧栏和主页；置顶与延河课堂的订阅、延河 2.0 的收藏同步。

<p align="center">
  <img src="docs/images/live.png" width="49%" alt="直播课程" />
  <img src="docs/images/search.png" width="49%" alt="搜索课程" />
</p>

<br>

#### F. 录播课程播放与下载

1. 在 `录播课程` 网格中选择课程后，进入节次列表。可将具体节次添加到 `幻灯片提取任务列表`，也可下载 `课堂摄像头录像`、`屏幕录制` 和 `教室麦克风` 音频。节次列表会显示你的观看进度。
2. 你也可以一次性将课程的所有节次添加到 `任务列表` 或 `下载队列`。
3. 如果只是想认真观看课程录像，可以直接点击某一节次的 `播放`，无需加入幻灯片提取任务列表。播放会从你在延河课堂上次看到的位置继续。
4. 在右侧栏中可管理 `任务列表` 及 `下载队列`；在 `任务列表` 中点击 `开始` 启动任务队列。提取或下载仍在进行时退出应用，应用会先确认，以免任务做到一半被掐掉。
5. 已经知道要哪一节时，可以在 `下载队列` 底部直接粘贴课时 ID 或延河课堂课时链接（如 `https://www.yanhekt.cn/session/821074`），选择 `摄像头`、`屏幕` 或 `麦克风` 后点 `下载`。

<p align="center">
  <img src="docs/images/recorded.png" width="49%" alt="录播课程网格" />
  <img src="docs/images/session.png" width="49%" alt="节次列表" />
</p>

<br>

---

处于观看模式时，可以同时观看 `屏幕录制` 和 `课堂摄像头` 视频；每个播放标签页相互独立，可在后台继续播放与提取。播放器支持键盘快捷键：空格 / `K` 播放暂停，方向键 ±5 秒，`M` 静音，`F` 全屏。

<p align="center">
  <img src="docs/images/playback.png" width="70%" alt="双流播放" />
</p>

部分课程附带教室麦克风录音，通常比教室环境音更清晰。播放器控制栏的 `音频来源` 可在 `视频自带音频` 和 `麦克风音频` 之间切换。老师没有佩戴麦克风时录音是静音的；应用默认会先检查录音里是否有人声，没有则不提供该选项。

<p align="center">
  <img src="docs/images/playback-audio.png" width="70%" alt="音频来源：麦克风音频" />
</p>

<br>

#### G. 延河 2.0

侧栏 `延河 2.0` 分组浏览延河 2.0 的课程，需要登录延河 2.0（见 [A. 登录](#a-登录)）。

1. `日历` 按天或按周显示课表：`全校课程` 列出当天各节次的所有课程，`我的课程` 显示本周你的课表。卡片标明 `可回放`、`直播中` 或 `未开始`，点击即可播放。

<p align="center">
  <img src="docs/images/yanhe2-calendar-week.png" width="70%" alt="延河 2.0 日历（本周我的课程）" />
</p>

2. `课程` 列出你在延河 2.0 的课程。进入一门课后，可把节次 `添加到提取任务`，下载摄像头、屏幕、麦克风录像，或 `下载字幕`；顶部按钮可一次处理整门课。
3. `搜索` 页的 `延河 2.0` 模式可按学期检索全校课程。

<p align="center">
  <img src="docs/images/yanhe2-curriculum.png" width="49%" alt="延河 2.0 我的课程" />
  <img src="docs/images/yanhe2-sessions.png" width="49%" alt="延河 2.0 节次列表" />
</p>

4. 播放页下方可在三个视图间切换：
   - `幻灯片提取`：与延河课堂录播相同，从屏幕录制中提取幻灯片。
   - `服务端幻灯片`：延河 2.0 已经截取好的幻灯片，点 `保存幻灯片` 存入对应课程的幻灯片文件夹（附带时间轴）。服务端幻灯片未经过滤，可在 `课程幻灯片` 中审查。
   - `服务端转写`：整节课的转写文字稿。播放器的字幕按钮可把它作为字幕显示；`下载字幕` 保存与屏幕录像同名的 `.srt` 文件，播放器会自动加载。

<p align="center">
  <img src="docs/images/yanhe2-playback.png" width="49%" alt="延河 2.0 服务端幻灯片" />
  <img src="docs/images/yanhe2-transcript.png" width="49%" alt="延河 2.0 服务端转写" />
</p>

> [!NOTE]
> 延河 2.0 每节课的转写时间都有不同的偏差。`设置 > 下载与播放 > 延河 2.0 字幕` 默认 `自动同步`：应用会对照录像音频测出每节课的偏差；测不出时不显示字幕，下载字幕时会询问是否按 `固定延迟` 下载。

能对应上延河课堂课程的延河 2.0 课程，保存的幻灯片和下载的录像会放进与延河课堂相同的文件夹、使用相同的文件名。

<br>

#### H. 幻灯片提取

1. 启动录播课程的 `幻灯片提取任务` 后，应用会依次按 `任务速度` 播放课程屏幕录制，并自动启动幻灯片提取。`任务列表` 中会显示任务进度，以及已完成项目的 `后处理` 状态（去重 / 排除 / AI 三个阶段的进度条）。
2. 在播放页面，可以通过控制栏选择 `视频源`、调整 `播放速度`，或进入 `画中画` 模式（控制栏仅在 `观看模式` 下可操作；录播课程处于 `任务模式` 时会被禁用，直播课程始终处于 `观看模式`）。
3. 切换到 `屏幕录制` 单流视图后，播放页面下方会显示 `幻灯片提取预览画廊`；在 `观看模式` 下可以手动开启或停止 `幻灯片提取`，也可随时手动触发 `后处理` 或 `删除` 已提取的幻灯片。点开某张幻灯片的预览后，可用 `复制`（或 `Cmd/Ctrl+C`）把图片放进剪贴板。
4. 录播提取会在幻灯片文件夹中输出时间轴（`timeline.json`），记录每一页出现的时间，供 `课程视频` 播放器跳转，以及分享链接使用。直播不会生成时间轴。

<p align="center">
  <img src="docs/images/tasklist.png" width="70%" alt="任务列表" />
</p>

<p align="center">
  <img src="docs/images/playback-screen.png" width="70%" alt="单流播放与幻灯片预览画廊" />
</p>

<br>

---

当 `下载完成后自动使用 C++ 提取器提取幻灯片` 功能启用时，下载屏幕录制视频会在下载完成后自动运行 `幻灯片提取` 和 `后处理`；`下载队列` 中每个项目下方会显示提取与三阶段后处理的进度。Extractor 2.0.0 及以上也可以输出时间轴。

<p align="center">
  <img src="docs/images/downloads.png" width="70%" alt="下载队列与自动提取" />
</p>

若在 `设置 > 扩展` 中开启 `启用随堂笔记`，处于观看模式并开始提取时，右侧栏会多一个 `笔记` 页，后处理确认保留的幻灯片会记进你选的 `笔记服务`。

`笔记` 页没有编辑器，而是这节课的去向和一列幻灯片队列：每张按截取顺序显示为 `排队中`、`正在追加…` 或 `已追加`。底部可 `暂停` / `继续`；写入失败时队列会自动暂停，点 `继续` 即从失败的那张重试。

- `Obsidian`：幻灯片以图片行追加到仓库里一条 Markdown 笔记的末尾，不写入其它内容。开启 `自动创建 Obsidian 笔记` 时一开始提取就建好这节课的笔记；否则先在队列里等着，由你点 `创建课程笔记` 或 `选择笔记…`（可以是任意仓库里的 `.md`）。
- `Notion`：每节课在 `笔记` 页点 `选择页面…`，幻灯片按顺序追加到那一页的末尾。

<p align="center">
  <img src="docs/images/watch-notes-obsidian.png" width="49%" alt="随堂笔记（Obsidian）" />
  <img src="docs/images/watch-notes-notion.png" width="49%" alt="随堂笔记（Notion，已暂停）" />
</p>

#### I. 工作区：课程幻灯片

审查、导出与分享都在左侧 `工作区 > 课程幻灯片`。

1. 点击进入 `课程幻灯片`，查看按 `课程` 分组的文件夹列表，并可进入某个文件夹后查看其图像。已分享的文件夹下方会显示分享链接。
2. 如需删除文件夹，点击 `选择` 并勾选目标文件夹。删除文件夹时，与该文件夹关联的回收站项目和裁剪前原始图像备份也会一并删除。
3. 同一 `选择` 模式也用于导出：勾选文件夹后可设置压缩、宽高比与格式，生成 PDF 或 PPTX（合并为一个文件，或按文件夹批量导出）。文件夹名称和顺序将决定 PDF 大纲标题与章节顺序。

<p align="center">
  <img src="docs/images/results-folders.png" width="70%" alt="课程幻灯片 - 文件夹" />
</p>

<p align="center">
  <img src="docs/images/pdfmaker.png" width="70%" alt="课程幻灯片 - 选择与导出" />
</p>

<br>

---

**分享幻灯片**：在 `选择` 模式下勾选文件夹，点击 `分享幻灯片`，应用会上传幻灯片并为每个文件夹生成一条分享链接（有时间轴时一并带上）。链接可 `复制`、`缩短`，或在浏览器中打开；文件夹更新后会生成新版本的链接，旧链接仍保留在列表中。

> [!IMPORTANT]
> 分享的幻灯片会上传到延河课堂的图片服务器，**上传内容是公开的，且无法删除**。请只分享你有权分享的内容。

**从链接克隆幻灯片**：粘贴别人的分享链接，应用会把其中的幻灯片复制成你输出目录中的一个文件夹；链接带有时间轴时也会一并复制，之后可在 `课程视频` 中按幻灯片跳转。

<p align="center">
  <img src="docs/images/clone-slides.png" width="70%" alt="从链接克隆幻灯片" />
</p>

<br>

---

进入某个文件夹后，可同时查看 `已提取` 与 `已移除` 的图像：

1. 可在 `保留上下文`、`仅看已提取` 和 `仅看已移除` 视图之间切换。
2. 对于被移除的幻灯片，使用移除原因进行筛选，包括 `重复`、`已排除`、`AI 过滤 - 非幻灯片`、`AI 过滤 - 编辑模式` 及 `手动`。
3. 滑动右下角的滑块可调整 `缩略图` 的大小。
4. 点击缩略图右上角的按钮可 `放大` 查看图片。
5. 点击左下角的 `全选` 按钮可全选当前筛选下的全部图像。
6. 若该文件夹有时间轴，预览元数据中会显示该页在录像中的出现时间。

<p align="center">
  <img src="docs/images/results-grid.png" width="70%" alt="课程幻灯片 - 图像网格" />
</p>

<br>

---

图像可能会因为被判定为非 `全屏播放的幻灯片` 或其他原因而被移除：
- `重复` 指类似 `A -> B -> A`，演讲者在演讲过程中重复播放某一幻灯片页面时，只保留第一次出现的页面，删除之后出现的页面图像。
- `已排除` 指与预先设置的排除项目一致的图像（如 `No Signal` 等）。
- `AI 过滤` 指 AI 判断应被移除的图像。
- `AI 过滤 - 编辑模式` 指 AI 判断为演示软件编辑模式的幻灯片图像。由于部分教师会在这一模式下放映幻灯片，此类图像会被单独标记；后处理默认会先尝试自动裁掉周围界面，裁成功则保留。

点击缩略图右上角的按钮即可放大查看图片，并在同一弹窗内进行裁剪等操作。

<p align="center">
  <img src="docs/images/results-preview.png" width="60%" alt="放大预览" />
</p>

> [!TIP]
> `被移除的图像` 不会出现在常规输出文件夹中；`被移除的图像` 会被移动至 `输出目录` 下的 `.autoslidesTrash` 文件夹；`被裁剪的图像` 的原始图像会被备份至 `输出目录` 下的 `.autoslidesCrop` 文件夹。

<br>

---

选择需要操作的图像后，可执行 `删除`、`恢复`、`自动裁剪`、`去除重复` 和 `清空回收站`：
- `删除` 可将 `已提取` 的图像以 `手动` 删除的原因移入回收站；
- `恢复` 可将 `已移除` 的图像恢复为 `已提取` 状态；`恢复` 下的额外选项 `还原已裁剪` 可将当前文件夹中所有被 `手动裁剪` 或 `自动裁剪` 的图像恢复为原始状态；
- `自动裁剪` 可对标记为 `已提取` 或 `AI 过滤 - 编辑模式` 的图像进行裁剪；额外选项 `设置裁剪基准` 和 `应用裁剪基准` 可将一张 `已裁剪` 或 `已自动裁剪` 的图像设为基准，并把同一裁剪区域应用到其他图像；
- `去除重复` 可对当前文件夹运行 `pHash 重复去除后处理`；其额外选项可选择是否在裁剪后自动运行 `去重`，移除裁剪后新出现的 `重复项`。

在放大预览中进入 `裁剪` 模式后，拖动裁剪框选定区域，点击 `应用裁剪` 即可（裁剪 `AI 过滤 - 编辑模式` 图像时会自动将其恢复）。

<p align="center">
  <img src="docs/images/results-crop.png" width="70%" alt="裁剪模式" />
</p>

<br>

#### J. 工作区：课程视频

`工作区 > 课程视频` 管理已下载的课堂录像，也可播放有幻灯片和时间轴、但还没有本地录像的节次。顶部可在 `资料库` 与 `列表` 之间切换。

`资料库` 按课程做成海报墙，只显示已识别的内容：文件名或文件夹里带有课程/课时编号（`__c…s…` 或 Emby `[yhid=…]`）的录像，以及带同样编号且含 `timeline.json` 的幻灯片文件夹。未识别的视频文件将显示在 `列表`。

<p align="center">
  <img src="docs/images/lectures-library.png" width="70%" alt="课程视频资料库" />
</p>

<br>

---

点进一门课后，上方是课程海报、教师、教室和文件数，标题旁的 `延河课堂` 会在浏览器中打开这门课。下方是可横向滚动的 `课时` 卡片，按周次、星期、节次排序（离线时从课时标题里解析）。卡片上的 `双路` 表示屏幕和摄像头都在本地；`屏幕` / `摄像头` 表示只下了一路；`在线` 表示这一路会从延河课堂补播；`麦克风` / `字幕` 表示旁边存有教室麦克风录音或字幕文件。最下方的 `关于` 汇总本地文件占用、周次范围，以及多少课时已有幻灯片和字幕。点 `播放` 或某一课时即可打开内置播放器。

<p align="center">
  <img src="docs/images/lectures-course.png" width="70%" alt="课程视频课时" />
</p>

<br>

---

播放器走本地文件协议，可同时看 `屏幕录制` 和 `摄像头`，两路对齐时间。只下了一路时，另一路会从服务器拉流同步。切到别的工作区时本地播放会暂停。

若该节有时间轴，进度条左侧会出现 `第 N 张` 章节按钮，点开是带缩略图的幻灯片条，当前页标为 `正在观看`；点击某一张即跳到录像里对应的时刻。拖动幻灯片条上方的分隔线可以调整缩略图大小，双击恢复默认。

<p align="center">
  <img src="docs/images/lectures-player.png" width="70%" alt="课程视频播放器与章节条" />
</p>

录像旁有同名的 `.srt` 字幕文件（例如从延河 2.0 下载的字幕）时，可打开字幕，或点 `字幕文稿` 在右侧显示全文，当前句高亮。

<p align="center">
  <img src="docs/images/lectures-transcript.png" width="70%" alt="课程视频字幕文稿" />
</p>

<br>

---

`列表` 按文件列出输出目录里的录像、字幕和幻灯片文件夹，可 `按课程分组`。点击 `选择` 勾选后：

- `重命名` 按 Emby/Jellyfin 习惯写成 `S01E01` 这类名字，可选是否写入教师、学年、学院、教室，并可同时重命名字幕文件；文件名里会留下 `[yhid=…]`，AutoSlides 之后仍能对上课程和节次。
- `生成视频` 用幻灯片和课堂音频（屏幕录像的音轨或教室麦克风录音）生成一个体积很小的视频，可选分辨率、画质、重复帧间隔和音频滤镜。需要带时间轴的幻灯片文件夹和对应的本地录音；进度显示在页面底部。

<p align="center">
  <img src="docs/images/lectures-make-video.png" width="70%" alt="课程视频列表与生成视频" />
</p>

<br>

#### K. 设置

`设置` 是主窗口中的一页，分为六个标签：`一般`、`图像处理`、`下载与播放`、`网络`、`AI`、`扩展`。修改后必须 `保存`；`取消` 会撤回所有标签中未保存的修改。

##### 设置 > 一般

1. 除前面介绍的输出目录、连接模式、搜索与课程同步外，`身份验证` 可设置 `记住密码`、`自动登录` 和 `同时登录延河 2.0`，也可以直接粘贴 `令牌` 或延河 2.0 JWT 登录。
2. 可调整主题和语言。界面语言支持简体中文、英语、日语和韩语。
3. 应用运行过程中可能积累较多 `缓存`，建议不定期清理；如果运行异常，可以尝试 `重置所有数据`。`重置所有数据` 不会删除 `输出目录` 下的任何文件。
4. 应用会把错误写入本机的日志文件；开启 `开发者模式` 后还会记录详细日志。点击 `打开日志文件夹` 即可查看，反馈问题时请附上。日志中的令牌、密码等会被隐去。

<p align="center">
  <img src="docs/images/settings-general.png" width="50%" alt="设置 - 一般" />
</p>

<br>

##### 设置 > 图像处理

1. 应用输出图像使用 PNG 格式，默认 `启用 PNG 色彩压缩`。
- 普通 PNG 图像通常使用“真彩色”模式存储，即每个像素的颜色由红、绿、蓝和透明度四个通道直接定义。这种模式能呈现数百万种颜色，但文件体积较大。
- `压缩 PNG 图像调色盘大小` 通过将普通 PNG 文件颜色量化为 128 种或更少的颜色以显著减小文件体积。
- 对于幻灯片图像，由于幻灯片通常只有有限数量的颜色，压缩的效果较好，视觉损失相对较小，同时文字仍保持清晰锐利。
2. 不建议随意调整图像处理的核心参数 `SSIM 阈值`。更高的 `全局结构相似性阈值` 表示更严格的匹配。可选预设包括：`自适应/严格(0.999)/标准(0.9987)/宽松(0.998)/自定义(0.990-0.9999)`。
- `自适应` 模式针对不同教学楼进行特殊优化，部分教学楼由于设备老旧，视频质量不佳，适用更宽松的阈值。
- `教室位置规则`："综教/理教/研楼" → 宽松；其他位置 → 正常。
- `严格` 模式下，检测的敏感度极高。
- `标准` 模式下，该值相对平衡，能有效检出少量文字增减的情境。

> [!NOTE]
> 建议仅在必要时调整 SSIM 阈值。即便 0.001 的微小变化也可能显著影响性能。

<p align="center">
  <img src="docs/images/settings-image-output.png" width="50%" alt="设置 - 图像输出与 SSIM" />
</p>

<br>

---

1. `后处理` 是在获取幻灯片后执行的过滤和排除流程，包含三个阶段：`重复去除`、`比对排除列表` 和 `AI 过滤`。这些阶段默认全部启用，你也可以单独关闭 `AI 过滤`。开启 `区分编辑模式` 时，还可选择对 `AI 过滤 - 编辑模式` 的帧先自动裁剪再决定是否丢弃，以及裁剪后再做一次去重。
2. 如果想统一排除某类图像，例如特殊错误页面，可以将其添加到 `pHash 排除列表`，应用会记录其哈希值用于后续比对。`排除列表` 预置了 `No Signal`、`No Input`、`Black Screen` 和 `Desktop` 等常见排除项的哈希值。

> [!TIP]
> 基于 pHash 的排除仅能有效排除几乎完全一致的图像。建议启用 AI 过滤功能进行智能过滤。
>
> 应用使用 256 位 pHash。不建议调整 256 位 pHash 的汉明距离阈值以更好地与应用整体协同工作。

<p align="center">
  <img src="docs/images/settings-postprocess.png" width="50%" alt="设置 - 后处理与排除列表" />
</p>

<br>

---

1. 自动裁剪功能同时使用 `Canny 边缘检测` 算法和 `YOLO` 机器学习模型。默认优先使用 `Canny 边缘检测`；它能精准识别幻灯片边框，但容易受遮挡影响。`YOLO` 模型可靠性更好，能覆盖多数裁剪场景，但裁剪范围可能与幻灯片边缘有轻微偏移。
2. 对于 `Canny 边缘检测` 算法，可调整 `宽高比容差`，即匹配检测到的幻灯片宽高比时，相对常见幻灯片比例 16:9 或 4:3 允许的最大偏差；其他自动裁剪参数不建议进行调整。
3. 如有自训练的检测模型，可在 `模型` 中选择自定义模型替代内置模型。

<p align="center">
  <img src="docs/images/settings-autocrop.png" width="50%" alt="设置 - 自动裁剪" />
</p>

<br>

##### 设置 > 下载与播放

1. 顶部 `下载完成后自动提取` 区域用于配置外部 `AutoSlides Extractor`。状态面板会列出当前程序支持的功能（例如输出时间轴需要 2.0.0 及以上）。
2. `下载并发数`、`下载工作线程数` 和 `下载重试次数` 控制下载行为。
3. `默认使用麦克风音频` 与 `提供前检查麦克风音频` 控制教室麦克风录音的使用；`延河 2.0 字幕` 选择 `自动同步` 或 `固定延迟`。
4. `从上次位置继续播放` 让录播和课程视频从你在延河课堂上次看到的位置开始播放，并在观看时更新进度（任务队列始终从头开始）。
5. `显示更多播放速度` 控制观看模式下是否显示 0.5-16 倍速选项；`阻止系统休眠` 可在视频播放和提取期间阻止系统休眠。
6. `关闭窗口后继续运行` 让应用在关闭窗口后留在后台，下载、任务和 `autoslides` 命令继续运行。
7. `从视频生成预览` 控制主页课程卡片的预览图：启用后从屏幕录制截取一帧作为预览，否则使用封面图。

<p align="center">
  <img src="docs/images/settings-playback.png" width="50%" alt="设置 - 下载与播放" />
</p>

<br>

##### 设置 > 网络

1. `内网网络接口` 可把内网模式的流量绑定到指定的本地网卡，其他流量仍使用系统默认路由。
2. `内网映射` 列出内网路线使用的域名和校园网地址（优先读取校园网 DNS，否则使用内置列表），点 `测试地址` 可检查每个地址的连通性和速度。
3. `代理` 分两组设置：`延河课堂与统一身份认证`（默认 `不使用代理`）和 `其他所有服务`（默认 `系统代理`），也可填写自定义代理。校园网地址和本机始终不经过代理。
4. `尽可能发送匿名请求` 会在公开的课程目录、搜索、课程信息和视频令牌请求上省略登录令牌；个人列表、节次列表和账号相关请求仍会带上身份。

<p align="center">
  <img src="docs/images/settings-network.png" width="50%" alt="设置 - 网络" />
</p>

<br>

##### 设置 > AI

1. `ML` 和 `LLM` 模式都可以在 `AI 行为` 中选择是否区分 `may_be_slide` 分类，即让模型单独判断图像是否处于幻灯片编辑模式。开启后，编辑模式帧会被单独标记为 `AI 过滤 - 编辑模式`，并可在自动裁剪后恢复。开启时还可分别编辑直播与录播模式下使用的三分类提示词。
2. `ML` 模式基于本地机器学习模型。面对训练数据覆盖不足的场景时，它的准确率可能下降，因此可使用更保守的置信度阈值：`主过滤器` 滑块设置“非幻灯片”的置信度区间（保留 / 复核 / 删除），处于“复核”区间的图像再由 `次过滤器` 的“是幻灯片”概率决定保留或删除。

<p align="center">
  <img src="docs/images/settings-ai-behaviour.png" width="49%" alt="设置 - AI 行为（LLM）" />
  <img src="docs/images/settings-ai-ml.png" width="49%" alt="设置 - AI（ML 模式）" />
</p>

3. 使用自定义 OpenAI 兼容接口时，可在补全参数表中选择是否发送 `max_tokens`、`temperature`、`top_p` 和思考相关字段。内置服务的这些参数由服务器管理。

<p align="center">
  <img src="docs/images/settings-ai-request.png" width="55%" alt="设置 - AI 请求与补全参数" />
</p>

<br>

##### 设置 > 扩展

1. `随堂笔记`：`启用随堂笔记` 控制播放时右侧的 `笔记` 页；`笔记服务` 可选 `Obsidian` 或 `Notion`。
2. `Obsidian`：选择 `仓库`（须含 `.obsidian` 文件夹，即用 Obsidian 打开过一次）和仓库内的 `笔记文件夹`（默认 `AutoSlides`）。图片放在仓库的附件文件夹设置指定的位置。
3. `Notion`：按 `连接 Notion` 的步骤在 Notion 中新建一个连接，把访问令牌粘贴进来并点 `连接`，应用会立即向 Notion 校验。令牌只保存在本机。
4. `工具`：勾选 `显示更多工具` 后，侧栏 `工作区` 下方会出现 `工具` 分组。
5. `命令行`：安装 `yhdl` 和 `autoslides` 两个命令，并可复制 `智能体技能` 的提示词交给 AI 智能体（见 [M. 命令行](#m-命令行)）。

<p align="center">
  <img src="docs/images/settings-addons-obsidian.png" width="49%" alt="设置 - 扩展（Obsidian）" />
  <img src="docs/images/settings-addons-notion.png" width="49%" alt="设置 - 扩展（Notion）" />
</p>

<br>

#### L. 工具

在 `设置 > 扩展` 中勾选 `显示更多工具` 后，从侧栏 `工作区` 下方的 `工具` 分组打开对应页面。工具页面会占用主内容区和右侧面板的空间。

1. 如果希望对任意网页视频运行幻灯片提取，可以使用 `网页捕获`。它支持手动输入网址、自动检测或手动选择页面视频元素，也支持绘制页面区域并持续监控画面变化。点击右上角的 `预设` 按钮可进入并自动登录延河官方网页。
2. `雨课堂` 可解决该平台原生课件导出带边框和水印的问题；如果教师使用雨课堂播放幻灯片，通常可在课程开始时一次性获取当前课件的所有页面。

<br>

#### M. 命令行

在 `设置 > 扩展 > 命令行` 中点击安装后，终端里会多出两个命令（需使用安装版应用）：

- `yhdl`：不打开窗口，直接在终端中搜索延河课堂课程、列出节次、下载录像。只支持延河课堂。
- `autoslides`：把命令交给正在运行的 AutoSlides，以当前登录的账号查找课程、把下载加入 `下载队列`、把节次加入 `任务列表` 并等待提取完成，也可浏览延河 2.0 并下载录像和字幕。可在设置中关闭 `允许命令行控制`。

```bash
yhdl --help
autoslides --help
```

`智能体技能` 会教 AI 智能体（如 Claude Code）使用这些命令：复制设置页中的提示词粘贴给智能体即可，技能随应用更新。技能说明见 [`skills/autoslides-cli/`](skills/autoslides-cli/)。

## 🧱 架构设计

本仓库包含五个被 git 跟踪的项目。根 README 同时是桌面应用的用户手册；开发者完整说明请参阅 **[docs/architecture.md](docs/architecture.md)**。

| 目录 | 角色 | 线上地址 / 产物 |
|------|------|-----------------|
| [`autoslides/`](autoslides/) | Electron 桌面客户端（Vue 3 + Vite + Forge），含 `yhdl` / `autoslides` 命令行 | GitHub Releases |
| [`web/`](web/) | 浏览器客户端：Hono Worker + Vue 3 SPA | [learn.ruc.edu.kg](https://learn.ruc.edu.kg) · [`web/README.md`](web/README.md) |
| [`share/`](share/) | 分享查看器 + 公共索引（Worker + 两套 React SPA） | [share.ruc.edu.kg](https://share.ruc.edu.kg) · [`share/README.md`](share/README.md) |
| [`relay/`](relay/) | 录播 HLS 防盗链中继（Worker，无 D1/KV） | [relay.ruc.edu.kg](https://relay.ruc.edu.kg) · [`relay/README.md`](relay/README.md) |
| [`indexer/`](indexer/) | Node 命令行：抓取延河课堂公开节次，生成公共索引数据和课程索引 | GitHub Actions · [`indexer/README.md`](indexer/README.md) |

图像分析算法（SSIM、pHash、ML 分类、自动裁剪）的数学推导请参阅 [AutoSlides Image Analysis Technical Report](docs/image-analysis-technical-report.pdf)。

### 各项目如何协作

```mermaid
flowchart LR
  Desktop["autoslides/<br/>Electron"]
  Web["web/<br/>learn.ruc.edu.kg"]
  Share["share/<br/>share.ruc.edu.kg"]
  Relay["relay/<br/>relay.ruc.edu.kg"]
  Indexer["indexer/<br/>GitHub Actions"]
  Yanhekt["延河课堂<br/>cbiz / cvideo / coss"]
  Yanhe2["延河 2.0<br/>aita"]

  Desktop -->|本地 127.0.0.1 代理| Yanhekt
  Desktop -->|本地代理 + 播放签名| Yanhe2
  Desktop -->|分享链接| Share
  Web -->|目录 / 登录 / 笔记| Yanhekt
  Web --> Yanhe2
  Web -->|录播 HLS| Relay
  Relay -->|签名后拉流| Yanhekt
  Share -->|匿名元数据 + 公开图片| Yanhekt
  Indexer -->|匿名抓取| Yanhekt
  Indexer -->|索引数据| Share
  Indexer -->|课程索引发布| Desktop
```

- **直播**：桌面和网页都直连延河课堂 CDN（桌面可选校园网 IP 映射）。
- **录播**：桌面走主进程本地 HTTP 代理（`videoProxyService`）；网页走 `relay/`。生产默认是 `direct` 模式——浏览器直连 `relay.ruc.edu.kg`，应用中继服务的校园网边缘策略；此时网页 Worker 同源的 `/playlist`、`/segment` 会 403。
- **延河 2.0**：桌面的请求在内网模式下走校园网地址；媒体经本地代理按请求签名。请求层说明见 [`docs/yanhe2-requests.md`](docs/yanhe2-requests.md)。
- **幻灯片**：桌面写本地 `slides_*` 文件夹（附带 `metadata.json` / `timeline.json`）；网页写 IndexedDB。
- **分享**：桌面 `分享幻灯片` 把图片上传到延河课堂的公开图片服务器，链接只存课程 / 课时 ID 和图片指纹，标题在读取时从延河课堂拉取；`share/` 解析这些链接。
- **课程索引**：`indexer/` 定期发布课程索引，桌面和命令行下载后用于往期学期的搜索与打开。

### 为什么推荐组合使用 `AutoSlides` 和 `AutoSlides Extractor`？

因为 `AutoSlides Extractor` 基于 C++ 构建，对于视频解码、逐帧分析、SSIM 计算等性能任务，C++ 实现直接调用 FFmpeg、OpenCV 和平台原生硬件能力，减少跨运行时开销；同时更精确地管理内存，使用分块处理、内存池、零拷贝缓冲区和 RAII 自动释放。C++ 版本还可以充分利用 CPU 指令集和硬件加速，包括 Apple Silicon 的 NEON、Intel/AMD 的 SSE/AVX/AVX2/AVX512，以及 VideoToolbox、CUDA、DirectML、OpenCL、Metal 等平台能力，把高强度的帧提取和相似度计算交给更适合这类任务的原生引擎。

### 开发者指南

**桌面**（`autoslides/`）：

```bash
cd autoslides
npm start              # 启动开发服务器（热重载）
npm run demo           # 以演示模式启动（虚构账户/课程，用于干净的截图）
npm run lint           # 运行 ESLint（含领域边界规则）
npm test               # 运行单元测试 (Vitest)
npx tsc --noEmit && npx vue-tsc --noEmit
npm run package        # 打包应用
npm run make:mac       # 生成 macOS DMG
npm run make:win       # 生成 Windows 安装包
npm run make:linux     # 生成 Linux AppImage/deb
```

文档截图通过演示模式 + Playwright 自动生成，再处理为 `docs/images/` 图像：

```bash
npm run screenshots:build   # 演示模式下重新截图（重新打包 + 截图）
npm run docs:images         # 重命名/拆分/复制到 ../docs/images（处理记录见 out/screenshots/NOTES.md）
```

**网页 / 索引 / 中继**（各自目录；先 `cp wrangler.example.jsonc wrangler.jsonc`）：

```bash
cd web
npm run build && npm run dev    # wrangler :8787，需先 build 出 dist/
# 另开终端：
npm run dev:web                 # Vite :5173，把 /api 代理到 :8787

cd share && npm run db:migrate && npm run deploy
cd relay && npm run dev         # 无前端构建
cd indexer && npm test          # 抓取器单元测试
```

部分必须保持行为一致的算法文件是有意复制的，由根目录 [`scripts/check-drift.mjs`](scripts/check-drift.mjs) 进行检查。改了 Electron ↔ 网页的复制文件之后：

```bash
node scripts/check-drift.mjs            # 与 CI 同一条
node scripts/check-drift.mjs --update   # 移植完成（或有意保持分叉）后再盖章
```

## 📮 联系我们

- **QQ 交流群**：[点击加入 AutoSlides 社区](https://qm.qq.com/cgi-bin/qm/qr?k=46c1-VkItO41Shd6vayUxoUUAwzGxYS2&jump_from=webapi&qr=1)

  <p>
    <a href="https://qm.qq.com/cgi-bin/qm/qr?k=46c1-VkItO41Shd6vayUxoUUAwzGxYS2&amp;jump_from=webapi&amp;qr=1"><img src="docs/images/community-qr.png" width="180" alt="AutoSlides QQ 群二维码" /></a>
    <br>使用手机 QQ 扫码，加入 AutoSlides 社区。
  </p>

- **电子邮件**：[info@ruc.edu.kg](mailto:info@ruc.edu.kg)
- **问题反馈**：[GitHub Issues](https://github.com/bit-admin/Yanhekt-AutoSlides/issues)

应用内也可以从用户菜单的 `反馈问题` 加入 QQ 群、发送邮件或提交问题。反馈问题时请附上日志文件（`设置 > 一般 > 打开日志文件夹`）。

---

<div align="center">
<p>Copyright © 2026 bit-admin.</p>
<p>
<a href="https://github.com/bit-admin/Yanhekt-AutoSlides">GitHub</a> •
<a href="mailto:info@ruc.edu.kg">Email</a> •
<a href="https://it.ruc.edu.kg/docs">Docs</a>
</p>
</div>
