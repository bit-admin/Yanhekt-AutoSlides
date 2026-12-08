import { copilotDoc } from "./copilot";
import { modelscopeDoc } from "./modelscope";
import type { Bi, DocEntry, DocSection } from "./types";

export type { Bi, DocEntry, DocSection, GuideDoc, GuideStep, ReadmeDoc } from "./types";

/**
 * The Documentation catalogue. Order here is the order on the home grid and in
 * the article sidebar. A new AI guide is one more entry in the first section.
 */
export const DOC_SECTIONS: DocSection[] = [
  {
    id: "ai",
    title: { en: "AI", zh: "AI" },
    blurb: {
      en: "Bring your own model to slide filtering.",
      zh: "为幻灯片筛选接入你自己的模型。",
    },
    entries: [modelscopeDoc, copilotDoc],
  },
  {
    id: "apps",
    title: { en: "User Guides", zh: "用户指南" },
    blurb: {
      en: "How to use the apps, from their GitHub repositories.",
      zh: "各应用的使用指南，来自各自的 GitHub 仓库。",
    },
    entries: [
      {
        kind: "readme",
        slug: "autoslides",
        title: { en: "AutoSlides", zh: "AutoSlides" },
        summary: {
          en: "Watch Yanhekt lectures and get the slides while the video plays.",
          zh: "观看延河课堂录像，边播放边提取幻灯片。",
        },
        owner: "bit-admin",
        repo: "Yanhekt-AutoSlides",
      },
      {
        kind: "readme",
        slug: "extractor",
        title: { en: "AutoSlides Extractor", zh: "AutoSlides Extractor" },
        summary: {
          en: "Turn a video you already have into slides with hardware decoding.",
          zh: "借助硬件解码，把已有的视频转换为幻灯片。",
        },
        owner: "bit-admin",
        repo: "AutoSlides-Extractor",
      },
    ],
  },
];

export const ALL_DOCS: DocEntry[] = DOC_SECTIONS.flatMap((s) => s.entries);

export const docBySlug = (slug: string): DocEntry | undefined => ALL_DOCS.find((d) => d.slug === slug);

export const sectionOf = (slug: string): DocSection | undefined =>
  DOC_SECTIONS.find((s) => s.entries.some((e) => e.slug === slug));

/** Picks the reader's language from a bilingual pair. */
export const pick = (text: Bi, locale: string): string => (locale === "zh" ? text.zh : text.en);
