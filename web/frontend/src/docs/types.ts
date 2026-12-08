// Structure for the Documentation pages (/docs).
//
// Two kinds of entry share one catalogue:
//   - `guide`: a step-by-step article written here, every string a bilingual
//     pair rendered in the reader's UI language (unlike the legal pages, which
//     print both languages at once);
//   - `readme`: one of our apps, whose documentation is its GitHub README,
//     fetched when the page opens (the same client the Desktop Apps page uses).

export interface Bi {
  en: string;
  zh: string;
}

/** Whether a step wants the proxy on or off (the Copilot guide's location check). */
export type StepTag = "proxy-on" | "proxy-off";

export interface GuideLink {
  label: Bi;
  /** Absolute URL, or an in-app path starting with `/`. */
  href: string;
}

/** A screenshot of a provider's interface, served from this site's own assets. */
export interface GuideImage {
  src: string;
  caption: Bi;
  width: number;
  height: number;
  /** A cropped menu rather than a full page: keep it from filling the column. */
  narrow?: boolean;
}

export interface GuideStep {
  title: Bi;
  paras: Bi[];
  tag?: StepTag;
  links?: GuideLink[];
  list?: Bi[];
  /** Text the reader copies or adapts, set in monospace with a Copy button. */
  template?: { text: string; note?: Bi };
  images?: GuideImage[];
}

export interface GuideDoc {
  kind: "guide";
  slug: string;
  title: Bi;
  /** One line for the catalogue and the page lead. */
  summary: Bi;
  intro: Bi;
  /** ISO date. */
  updated: string;
  minutes: number;
  notice?: { title: Bi; text: Bi };
  steps: GuideStep[];
  closing?: Bi;
  /** Attribution for screenshots not taken from our own apps. */
  credits?: Bi;
}

export interface ReadmeDoc {
  kind: "readme";
  slug: string;
  title: Bi;
  summary: Bi;
  owner: string;
  repo: string;
}

export type DocEntry = GuideDoc | ReadmeDoc;

export interface DocSection {
  id: string;
  title: Bi;
  /** One line under the section heading on the Documentation home. */
  blurb: Bi;
  entries: DocEntry[];
}
