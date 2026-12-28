/// <reference types="vite/client" />

/**
 * True only in the demo build (`vite.demo.config.ts` defines it; the normal
 * build defines it as `false`). Because it is a compile-time constant, every
 * `if (__DEMO__)` branch and the modules it reaches are dropped from the
 * production bundle entirely.
 */
declare const __DEMO__: boolean;

/**
 * True only in the build served at /webvpn/ for the school WebVPN
 * (`vite.webvpn.config.ts`). A constant like `__DEMO__`: the main site carries
 * none of it.
 */
declare const __WEBVPN__: boolean;

/**
 * Where the Worker runs, from wrangler `placement.region` at build time
 * (`vite.shared.ts` `buildPlacement`), for the Connection page. Unknown
 * outside a Vite build (tests): read it through `lib/connection/buildPlacement.ts`.
 */
declare const __PLACEMENT__: import("./lib/connection/placement").StampedPlacement;

interface ImportMetaEnv {
  /** A holiday's name, `mourning` or `off` (`lib/specialMode.ts`); unset leaves it to the calendar. */
  readonly VITE_SPECIAL_MODE?: string;
}

declare module "*.vue" {
  import type { DefineComponent } from "vue";
  const component: DefineComponent<object, object, unknown>;
  export default component;
}
