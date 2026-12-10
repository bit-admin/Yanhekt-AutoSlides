import type { GuideDoc } from "./types";

export const copilotDoc: GuideDoc = {
  kind: "guide",
  slug: "copilot",
  updated: "2026-12-08",
  minutes: 9,
  title: {
    en: "GitHub Copilot through GitHub Education",
    zh: "通过 GitHub Education 开通 GitHub Copilot",
  },
  summary: {
    en: "Students can claim GitHub's education benefits, which include Copilot. The application is mostly paperwork, and it fails for ordinary reasons: a name that does not match, or a proxy that puts you in the wrong country.",
    zh: "学生可以申请 GitHub 的教育福利，其中包含 Copilot。申请过程基本是填表，而失败往往出于很平常的原因：姓名对不上，或者代理把你的位置放到了别的国家。",
  },
  intro: {
    en: "The whole flow is: prepare a university email, set up the GitHub account properly, apply for Education, and upload proof that you are a student. None of it is difficult. Almost every rejection comes from one of two things: the name on your profile not matching the name on your evidence, or a proxy making it look as though you are nowhere near the campus you attend.",
    zh: "整个流程是：准备学校邮箱、把 GitHub 账户设置妥当、申请 Education、上传在读证明。每一步都不难。几乎所有被拒的情况都出自两件事之一：个人资料上的姓名与证明材料上的姓名对不上，或者代理让你看起来根本不在你就读的校园附近。",
  },
  notice: {
    title: { en: "About the network", zh: "关于网络" },
    text: {
      en: "GitHub is usually reachable from campus, though the connection drops now and then; retry later if it does. A proxy is fine for the account-setup steps. It is not fine for the application itself: the Education steps check your location, and you should be on the campus network, physically on campus, with the proxy off.",
      zh: "校园网内通常可以直接访问 GitHub，只是连接偶有中断，遇到时稍后重试即可。账户设置阶段使用代理没有问题；但申请本身不行——Education 步骤会核对你的位置，此时应当身处校园、使用校园网，并关闭代理。",
    },
  },
  steps: [
    {
      title: { en: "Activate your university email", zh: "激活学校邮箱" },
      paras: [
        {
          en: "Make sure you have a working university mailbox and can sign in to it with your campus SSO account. If you would rather not expose your student number, most campus mail systems let you set an alias under Settings → Aliases.",
          zh: "先确认你有一个可用的学校邮箱，并能用校园 SSO 账号登录。如果不想暴露学号，多数校园邮箱系统允许在「设置 › 设置别名」中设置别名。",
        },
      ],
    },
    {
      title: { en: "Register GitHub with that address", zh: "用该邮箱注册 GitHub" },
      paras: [
        {
          en: "Create the account with your university address and complete email verification before going any further.",
          zh: "使用学校邮箱注册账号，并在继续之前完成邮箱验证。",
        },
      ],
      list: [
        {
          en: "Keep the university address as the primary one — it is what the reviewer looks at first.",
          zh: "把学校邮箱设为主邮箱——审核时首先看的就是它。",
        },
        {
          en: "Finish verification before touching the security settings.",
          zh: "先完成邮箱验证，再去处理安全设置。",
        },
      ],
      links: [{ label: { en: "Open GitHub sign-up", zh: "打开 GitHub 注册" }, href: "https://github.com/signup" }],
    },
    {
      title: { en: "Turn on two-factor authentication", zh: "开启双重验证" },
      tag: "proxy-on",
      paras: [
        {
          en: "Open Security settings and add a second factor. An authenticator app is the least troublesome option — install one on your phone and scan the code GitHub shows you.",
          zh: "打开 Security 设置并添加第二验证要素。验证器应用是最省事的方式——在手机上装一个，扫描 GitHub 显示的二维码即可。",
        },
      ],
      links: [
        { label: { en: "Open security settings", zh: "打开 Security 设置" }, href: "https://github.com/settings/security" },
      ],
    },
    {
      title: { en: "Set your real name and a billing address", zh: "填写真实姓名与账单地址" },
      tag: "proxy-on",
      paras: [
        {
          en: "On the Profile page, set Name to your real name in Latin script — for 张三, write SAN ZHANG. You can change it back to a nickname once you are verified. Then add a billing address under Payment information.",
          zh: "在 Profile 页面，把 Name 设为真实姓名的拉丁写法——张三就写 SAN ZHANG。通过认证之后可以改回昵称。随后在 Payment information 页面填写账单地址。",
        },
        {
          en: "This is the step that decides the outcome. The name here must match the name on the evidence you upload exactly, capitalisation included. Substitute your own institution's details into the shape below.",
          zh: "这一步决定成败。此处的姓名必须与你上传的证明材料完全一致，包括大小写。请把下面模板中的信息替换为你所在院校的实际信息。",
        },
      ],
      links: [
        { label: { en: "Open profile settings", zh: "打开 Profile 设置" }, href: "https://github.com/settings/profile" },
        { label: { en: "Open billing settings", zh: "打开账单设置" }, href: "https://github.com/settings/billing/payment_information" },
      ],
      template: {
        text: "SAN ZHANG\n8 AND 9 YDS LIANGXIANG EAST RD\nBEIJING INSTITUTE OF TECHNOLOGY LIANGXIANG CAMPUS\nBEIJING, BEIJING 100081\nCHINA",
        note: {
          en: "A worked example. Replace every line with your own institution's address.",
          zh: "示例。请将每一行替换为你所在院校的实际地址。",
        },
      },
    },
    {
      title: { en: "Move to a phone", zh: "改用手机操作" },
      tag: "proxy-on",
      paras: [
        {
          en: "Sign in to GitHub in Chrome on your phone and continue there. The application form behaves better on mobile, and the next step needs a device that can report a location.",
          zh: "在手机的 Chrome 浏览器中登录 GitHub，之后的步骤都在手机上进行。申请表单在移动端表现更好，而且下一步需要一台能够上报位置的设备。",
        },
      ],
    },
    {
      title: { en: "Open the Education benefits page", zh: "打开 Education 申请页面" },
      tag: "proxy-off",
      paras: [
        {
          en: "Go to the Education benefits page over the campus network. Try the direct connection a few times before reaching for anything else. If you had to use a proxy to load the page, turn it off before you begin the application.",
          zh: "通过校园网打开 Education Benefits 页面。在考虑其他办法之前，先多试几次直连。如果你不得不用代理才打开了页面，请在开始申请之前关闭它。",
        },
      ],
      links: [
        {
          label: { en: "Open Education benefits", zh: "打开 Education Benefits" },
          href: "https://github.com/settings/education/benefits",
        },
      ],
    },
    {
      title: { en: "Apply, and allow location access", zh: "提交申请并开启定位" },
      tag: "proxy-off",
      paras: [
        {
          en: "Follow the form. It will ask for permission to read your location: grant it, and make sure you are physically on campus when you do. This is the check a proxy breaks.",
          zh: "按表单提示操作。过程中会请求定位权限：请予以授权，并确保此时你本人就在校园内。代理破坏的正是这一项核对。",
        },
      ],
    },
    {
      title: { en: "Upload a dated school ID", zh: "上传带日期的学生证件" },
      tag: "proxy-off",
      paras: [
        {
          en: "Choose the first option, Dated school ID. Put your campus card on a sheet of white paper and write the English translation beside it — printed is better than handwritten, because the reviewer's OCR has to read it. Photograph both together in a single frame.",
          zh: "选择第一项 Dated school ID。把校园卡放在一张白纸上，旁边写上英文对照信息——打印比手写更好，因为审核方的 OCR 需要读取它。拍照时确保校园卡与你写好的信息出现在同一张照片里。",
        },
      ],
      template: {
        text: "Student ID Card\n\nName: SAN ZHANG\nStudent ID: 1120250000\nSchool: Beijing Institute of Technology\nDate of Issue: 20 August 2025\nValid Until: 30 June 2029",
        note: {
          en: "Name must match your GitHub profile exactly, given name first. The student number must match the card. Issue date in the past, expiry date in the future.",
          zh: "姓名须与 GitHub 资料完全一致，采用名在前、姓在后的顺序。学号须与校园卡一致。签发日期填过去的时间，有效期填仍然有效的将来时间。",
        },
      },
    },
    {
      title: { en: "Submit and wait", zh: "提交并等待审核" },
      paras: [
        {
          en: "If the details are consistent, submit. Should the system ask why you appear not to be at your school, that is the proxy question — you can explain, but applications that raise it are harder to get through, which is why the location steps are worth doing properly the first time.",
          zh: "信息一致即可提交。若系统询问你为何看起来不在学校，那正是代理带来的问题——你可以作出说明，但触发该问题的申请通过起来更难，这也正是值得第一次就把定位步骤做对的原因。",
        },
        {
          en: "Approval usually takes a few days. Once it lands, the student benefits — Copilot among them — are active on your account.",
          zh: "审核通常需要几天。通过之后，学生福利即在你的账户上生效，其中包括 Copilot。",
        },
      ],
    },
    {
      title: { en: "Sign in from AutoSlides", zh: "在 AutoSlides 中登录" },
      paras: [
        {
          en: "Open the AutoSlides desktop app, go to Settings → AI and set Service Type to GitHub Copilot. Choose Sign in with GitHub, enter the code it shows on GitHub, and you are done. Copilot is offered in the desktop app only; on the web, use the built-in service or a custom one.",
          zh: "打开 AutoSlides 桌面版，进入「设置 › AI」，把服务类型设为 GitHub Copilot。点击「使用 GitHub 登录」，在 GitHub 上输入它显示的验证码即可。Copilot 仅在桌面版中提供；网页版请使用内置服务或自定义服务。",
        },
      ],
      links: [{ label: { en: "Get the desktop app", zh: "下载桌面版" }, href: "/apps" }],
    },
  ],
};
