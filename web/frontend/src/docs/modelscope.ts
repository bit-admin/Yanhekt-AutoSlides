import type { GuideDoc } from "./types";
import register from "../assets/docs/ms-register.webp";
import bind from "../assets/docs/ms-bind.webp";
import aliyunLogin from "../assets/docs/ms-aliyun-login.webp";
import verify from "../assets/docs/ms-verify.webp";
import token from "../assets/docs/ms-token.webp";

export const modelscopeDoc: GuideDoc = {
  kind: "guide",
  slug: "modelscope",
  updated: "2026-12-08",
  minutes: 4,
  title: {
    en: "Getting a ModelScope API key",
    zh: "获取 ModelScope API 密钥",
  },
  summary: {
    en: "The quickest way to give AutoSlides a vision model of your own: verified ModelScope accounts get a daily allowance of free API calls.",
    zh: "为 AutoSlides 配置自己的视觉模型最快的一条路：完成实名认证的 ModelScope 账户每日可获得一定额度的免费 API 调用。",
  },
  intro: {
    en: "AutoSlides can use a vision model to tell a real slide apart from a desktop, a login screen or a half-finished edit. Besides the built-in service, you can point it at a provider you control. For most students ModelScope is the most practical option: registration is free, and verified accounts get a daily allowance of calls across the open multimodal models at no cost.",
    zh: "AutoSlides 可以借助视觉模型，把真正的幻灯片与桌面、登录界面或编辑中的半成品区分开。除内置服务外，你也可以指向一个由你掌控的服务商。对多数同学来说，ModelScope 是最切实的选择：注册免费，完成实名认证后，每日即可在各主流开源多模态模型上获得一定额度的免费调用。",
  },
  notice: {
    title: { en: "Before you start", zh: "开始之前" },
    text: {
      en: "Verification is handled by the provider and needs a mainland payment account. The key you end up with is yours: AutoSlides keeps it on your own device and sends it only to the provider you chose.",
      zh: "实名认证由服务商完成，需要一个中国大陆的支付账户。最终得到的密钥属于你自己：AutoSlides 只将其保存在你的设备上，且仅发送给你所选择的服务商。",
    },
  },
  steps: [
    {
      title: { en: "Register a ModelScope account", zh: "注册 ModelScope 账户" },
      paras: [
        {
          en: "Start at the official registration page. If you already have an account, sign in and skip to the next step.",
          zh: "从官方注册页面开始。如果你已有账户，登录后直接跳到下一步。",
        },
      ],
      links: [{ label: { en: "Open the registration page", zh: "前往注册页面" }, href: "https://modelscope.cn/register" }],
      images: [
        {
          src: register,
          width: 1280,
          height: 726,
          caption: { en: "The ModelScope registration page", zh: "ModelScope 注册界面" },
        },
      ],
    },
    {
      title: { en: "Bind an Alibaba Cloud account", zh: "绑定阿里云账户" },
      paras: [
        {
          en: "Sign in, then open the avatar menu at the top right and choose to bind an Alibaba Cloud account. On the Alibaba Cloud side you can sign in or register by scanning the code with Alipay.",
          zh: "登录后点击右上角头像下拉栏，选择「绑定阿里云账号」。在阿里云一侧，可使用支付宝扫码登录或注册。",
        },
      ],
      images: [
        {
          src: bind,
          width: 600,
          height: 895,
          narrow: true,
          caption: {
            en: "“Bind Alibaba Cloud account” sits in the avatar menu at the top right",
            zh: "「绑定阿里云账号」位于右上角头像下拉菜单中",
          },
        },
        {
          src: aliyunLogin,
          width: 1280,
          height: 515,
          caption: { en: "The Alibaba Cloud sign-in page", zh: "阿里云登录界面" },
        },
      ],
    },
    {
      title: { en: "Complete identity verification", zh: "完成实名认证" },
      paras: [
        {
          en: "Open the verification page in the Alibaba Cloud account centre and complete personal verification through Alipay. The free allowance is granted to verified accounts only.",
          zh: "进入阿里云账号中心的账号认证界面，在个人认证区域选择「个人支付宝认证」并完成。免费额度仅向已实名认证的账户发放。",
        },
      ],
      images: [
        {
          src: verify,
          width: 1280,
          height: 298,
          caption: {
            en: "Identity verification in the Alibaba Cloud account centre",
            zh: "阿里云账号中心的账号认证界面",
          },
        },
      ],
    },
    {
      title: { en: "Copy your access token", zh: "获取访问令牌" },
      paras: [
        {
          en: "Go to Home → Access Tokens. ModelScope creates a token named default for you; that is the one to use.",
          zh: "进入「首页 › 访问令牌」页面。ModelScope 会自动为你创建一个名为 default 的令牌，用它即可。",
        },
      ],
      links: [{ label: { en: "Open access tokens", zh: "打开访问令牌" }, href: "https://modelscope.cn/my/myaccesstoken" }],
      images: [
        {
          src: token,
          width: 1000,
          height: 312,
          caption: { en: "The Home → Access Tokens page", zh: "「首页 › 访问令牌」页面" },
        },
      ],
    },
    {
      title: { en: "Paste it into AutoSlides", zh: "填入 AutoSlides" },
      paras: [
        {
          en: "In the desktop app, open Settings → AI and set Service Type to Custom: the API base URL and a list of ModelScope models are filled in for you, so paste the token as the API key and save.",
          zh: "桌面版打开「设置 › AI」，把服务类型设为「自定义」：API 地址和一组 ModelScope 模型会自动填好，只需把令牌粘贴为 API 密钥并保存。",
        },
        {
          en: "On the web, open Settings, choose Custom as the AI service, and enter the address below with the token and a model name.",
          zh: "网页版打开「设置」，将 AI 服务选为「自定义」，填入下面的地址、令牌和模型名称。",
        },
      ],
      template: {
        text: "https://api-inference.modelscope.cn/v1",
        note: { en: "The ModelScope API base URL.", zh: "ModelScope 的 API 地址。" },
      },
      list: [
        {
          en: "Qwen/Qwen3.5-397B-A17B: the most capable, and the slowest.",
          zh: "Qwen/Qwen3.5-397B-A17B：能力最强，速度最慢。",
        },
        {
          en: "Qwen/Qwen3.5-35B-A3B: a sensible default for slide classification.",
          zh: "Qwen/Qwen3.5-35B-A3B：用于幻灯片分类的稳妥之选。",
        },
        {
          en: "Qwen/Qwen3.5-27B: another model to fall back on when the others are used up.",
          zh: "Qwen/Qwen3.5-27B：其他模型额度用尽时的备选。",
        },
      ],
      links: [
        { label: { en: "Get the desktop app", zh: "下载桌面版" }, href: "/apps" },
        { label: { en: "Open AutoSlides Web", zh: "打开网页版" }, href: "/" },
      ],
    },
  ],
  closing: {
    en: "Each model also has its own smaller daily cap; the remaining allowance is counted per model, not per account. The desktop app's ModelScope Model Chain moves on to the next model by itself when one is used up. On the web, switch to another model in the same family and carry on.",
    zh: "每个模型另有各自较小的每日上限，剩余额度按模型计算，而非按账户。桌面版的「ModelScope 模型链」会在某个模型用尽后自动换用下一个；网页版则手动换用同系列的另一个模型继续即可。",
  },
  credits: {
    en: "Screenshots are taken from ModelScope's and Alibaba Cloud's own documentation and served from this site, so the steps stay followable when those pages move. They remain the property of their respective owners.",
    zh: "文中截图取自 ModelScope 与阿里云官方文档，并由本站托管，以便原页面变动后仍可照此操作。版权归各自所有者所有。",
  },
};
