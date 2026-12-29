import { watch } from "vue";
import { createRouter, createWebHashHistory, createWebHistory } from "vue-router";
import { i18n } from "../i18n";
import type { NavTarget } from "../stores/navigationStore";
import { trackPendingNavigation } from "./pendingNavigation";
// Eager: the browse tabs. These are what a cold visit lands on and what the
// sidebar flips between constantly, so switching must never wait on a network
// round-trip. They live behind MainContent's KeepAlive.
import HomePage from "../components/course/HomePage.vue";
import CoursePage from "../components/course/CoursePage.vue";
import SearchPage from "../components/course/SearchPage.vue";
import RecordedCourseRoute from "../components/course/RecordedCourseRoute.vue";

// Lazy: the player, Settings, and the full-page workspaces. This keeps heavy
// dependencies like hls.js, Editor.js, and export tools out of the entry chunk.
// Settings is also an infrequent destination, unlike the eager browse tabs.
//
// vue-router awaits the loader inside the navigation guard, so the view still
// renders in one paint — there is no flash of an empty route. KeepAlive keeps
// working on the cached ones (Slides/Notes): it unwraps the async component
// before matching its `include` list by name.
const SettingsPage = () => import("../components/SettingsPage.vue");
const SlidesPage = () => import("../components/slides/SlidesPage.vue");
const NotesPage = () => import("../components/notes/NotesPage.vue");
const PlayerRoute = () => import("../components/video/PlayerRoute.vue");
const LoginPage = () => import("../components/LoginPage.vue");
const AppsPage = () => import("../components/AppsPage.vue");
const DocsHome = () => import("../components/docs/DocsHome.vue");
const DocsArticlePage = () => import("../components/docs/DocsArticlePage.vue");
const LegalPage = () => import("../components/legal/LegalPage.vue");
const ImageComparisonPage = () => import("../components/lab/ImageComparisonPage.vue");
const ConnectionPage = () => import("../components/ConnectionPage.vue");
const WebvpnPage = () => import("../components/WebvpnPage.vue");
const SupportPage = () => import("../components/support/SupportPage.vue");

// Routes are the source of truth for navigation; navigationStore is a thin
// façade over this instance. Exported as a module singleton so the singleton
// stores/composables can import it directly (useRouter() only works in setup).
declare module "vue-router" {
  interface RouteMeta {
    /** Which sidebar/bottom-nav entry this route highlights. */
    nav?: NavTarget;
    /** Cached in MainContent's KeepAlive; playback must stay false. */
    keepAlive?: boolean;
    /** i18n key for document.title. */
    titleKey?: string;
    /** Renders standalone in App.vue — no Header/LeftPanel/bottom nav. */
    fullPage?: boolean;
    /**
     * Shows nothing about the signed-in account, so a cold load here does not
     * verify the stored token (`/v1/user`, plus the subscription sync it
     * triggers). Navigating on to any other route verifies as usual.
     */
    skipSession?: boolean;
  }
}

/** Not in the WebVPN edition: WebVPN refuses the server note images are on, the Lab has little use there, and `/vpn` leads to it. */
const EDITION_LEFT_OUT = new Set(["notes", "notes-detail", "image-comparison", "webvpn"]);

export const router = createRouter({
  // The demo build is a plain static bundle under /demo/, where a deep link
  // has to resolve to one real file: Workers' SPA fallback serves the ROOT
  // index.html for anything it does not recognise, which would hand /demo/live
  // to the real app. Hash routes keep every URL pointing at /demo/index.html.
  // The WebVPN edition is one file under /webvpn/ for the same reason; without a base
  // it takes whatever address WebVPN gave the page.
  history: __WEBVPN__ ? createWebHashHistory() : __DEMO__ ? createWebHashHistory(import.meta.env.BASE_URL) : createWebHistory(),
  routes: [
    {
      name: "home",
      path: "/",
      component: HomePage,
      meta: { nav: "home", keepAlive: true, titleKey: "navigation.home" },
    },
    {
      name: "live",
      path: "/live",
      component: CoursePage,
      props: { mode: "live" },
      meta: { nav: "live", keepAlive: true, titleKey: "navigation.live" },
    },
    {
      name: "recorded",
      path: "/recorded",
      component: CoursePage,
      props: { mode: "recorded" },
      meta: { nav: "recorded", keepAlive: true, titleKey: "navigation.recorded" },
    },
    {
      // YouTube-style Subscriptions grid (same CoursePage shell as Recordings).
      name: "subscriptions",
      path: "/subscriptions",
      component: CoursePage,
      props: { mode: "subscriptions" },
      meta: {
        nav: "subscriptions",
        keepAlive: true,
        titleKey: "navigation.subscriptions",
      },
    },
    {
      // Every course playlist: the same grid, a card per playlist.
      name: "playlists",
      path: "/playlists",
      component: CoursePage,
      props: { mode: "playlists" },
      meta: { nav: "playlists", keepAlive: true, titleKey: "navigation.playlists" },
    },
    {
      // A course playlist: the Subscriptions grid with one playlist's courses.
      name: "playlist",
      path: "/playlist/:playlistId",
      component: CoursePage,
      props: (route) => ({ mode: "playlist", playlistId: String(route.params.playlistId) }),
      meta: { nav: "playlist", keepAlive: true, titleKey: "navigation.playlist" },
    },
    {
      name: "recorded-course",
      path: "/recorded/:courseId",
      component: RecordedCourseRoute,
      meta: { nav: "recorded", keepAlive: true },
    },
    {
      name: "search",
      path: "/search",
      component: SearchPage,
      meta: { nav: "search", keepAlive: true, titleKey: "navigation.search" },
    },
    {
      // Standalone Photos-like workspace: fullPage drops the YouTube shell.
      // slides + slides-folder share one KeepAlive instance (see App.vue).
      name: "slides",
      path: "/slides",
      component: SlidesPage,
      meta: { fullPage: true, keepAlive: true, skipSession: true, titleKey: "navigation.slidesReview" },
    },
    {
      name: "slides-folder",
      path: "/slides/:folderName",
      component: SlidesPage,
      meta: { fullPage: true, keepAlive: true, skipSession: true, titleKey: "navigation.slidesReview" },
    },
    {
      // Standalone Notion-like workspace: fullPage drops the YouTube shell.
      // notes + notes-detail share one KeepAlive instance (see App.vue).
      name: "notes",
      path: "/notes",
      component: NotesPage,
      meta: { fullPage: true, keepAlive: true, titleKey: "navigation.notes" },
    },
    {
      name: "notes-detail",
      path: "/notes/:noteId",
      component: NotesPage,
      meta: { fullPage: true, keepAlive: true, titleKey: "navigation.notes" },
    },
    {
      name: "settings",
      path: "/settings",
      component: SettingsPage,
      meta: { nav: "settings", keepAlive: true, titleKey: "settings.settings" },
    },
    {
      name: "login",
      path: "/login",
      component: LoginPage,
      meta: { fullPage: true, keepAlive: false, titleKey: "webAuth.pageTitle" },
    },
    {
      // Opened in its own tab from the sidebar; standalone chrome so it reads
      // as a product page rather than a view inside the player app.
      name: "apps",
      path: "/apps",
      component: AppsPage,
      meta: { fullPage: true, keepAlive: false, skipSession: true, titleKey: "apps.pageTitle" },
    },
    {
      // Documentation: the catalogue, then one page per guide or app manual.
      // Opened in its own tab from the sidebar and from the desktop app.
      name: "docs",
      path: "/docs",
      component: DocsHome,
      meta: { fullPage: true, keepAlive: false, skipSession: true, titleKey: "docs.pageTitle" },
    },
    // Developer Docs: a page per file under the repository's docs/, listed by
    // docs/README.md. The bare prefix has nothing of its own.
    { path: "/docs/dev", redirect: { name: "docs" } },
    {
      name: "docs-dev",
      path: "/docs/dev/:page(.*)",
      component: DocsArticlePage,
      props: true,
      meta: { fullPage: true, keepAlive: false, skipSession: true },
    },
    {
      // No titleKey: the page titles the tab after the article.
      name: "docs-article",
      path: "/docs/:slug",
      component: DocsArticlePage,
      props: true,
      meta: { fullPage: true, keepAlive: false, skipSession: true },
    },
    {
      // Lab tool: SSIM/pHash calibration (was root test-image-comparison.html).
      name: "image-comparison",
      path: "/test",
      component: ImageComparisonPage,
      meta: { fullPage: true, keepAlive: false, skipSession: true, titleKey: "lab.imageComparison" },
    },
    {
      // How this browser reaches the site and where recordings travel. Linked
      // from the sidebar footer and the first-run notice, opened in its own tab.
      name: "connection",
      path: "/connection",
      component: ConnectionPage,
      meta: { fullPage: true, keepAlive: false, skipSession: true, titleKey: "connection.pageTitle" },
    },
    {
      // The short link to the WebVPN edition, for places outside the app too.
      name: "webvpn",
      path: "/vpn",
      component: WebvpnPage,
      meta: { fullPage: true, keepAlive: false, skipSession: true, titleKey: "webvpn.pageTitle" },
    },
    {
      // Contact Support: a message to the team, sent by email. Opened in its own
      // tab from the Feedback modal and from the desktop app, whose link brings
      // a one-off token (lib/supportLaunch.ts). The page checks the sign-in
      // itself (the browser's own only when no such token came).
      name: "support",
      path: "/support",
      component: SupportPage,
      meta: { fullPage: true, keepAlive: false, skipSession: true, titleKey: "support.pageTitle" },
    },
    {
      // Route names match LegalDocId — the legal sidebar links by name.
      name: "terms",
      path: "/terms",
      component: LegalPage,
      props: { docId: "terms" },
      meta: { fullPage: true, keepAlive: false, skipSession: true, titleKey: "legal.terms" },
    },
    {
      name: "privacy",
      path: "/privacy",
      component: LegalPage,
      props: { docId: "privacy" },
      meta: { fullPage: true, keepAlive: false, skipSession: true, titleKey: "legal.privacy" },
    },
    // Older links to the storage disclosure land on Privacy.
    { path: "/disclosure", redirect: { name: "privacy" } },
    {
      name: "copyright",
      path: "/copyright",
      component: LegalPage,
      props: { docId: "copyright" },
      meta: { fullPage: true, keepAlive: false, skipSession: true, titleKey: "legal.copyright" },
    },
    {
      name: "cross-border",
      path: "/cross-border-disclosure",
      component: LegalPage,
      props: { docId: "cross-border" },
      meta: { fullPage: true, keepAlive: false, skipSession: true, titleKey: "legal.crossBorder" },
    },
    {
      name: "player-live",
      path: "/player/live/:courseId",
      component: PlayerRoute,
      meta: { nav: "live", keepAlive: false },
    },
    {
      name: "player-recorded",
      path: "/player/recorded/:courseId/:sessionId",
      component: PlayerRoute,
      meta: { nav: "recorded", keepAlive: false },
    },
    { path: "/:pathMatch(.*)*", redirect: "/" },
  ],
});

if (__WEBVPN__) {
  router.beforeEach((to) => (EDITION_LEFT_OUT.has(String(to.name)) ? { name: "home" } : true));
}

// The demo makes no request outside itself, and this page is one.
if (__DEMO__) {
  router.beforeEach((to) => (to.name === "webvpn" ? { name: "home" } : true));
}

// Drives the top progress bar and ignores repeat clicks while a route loads.
export const pendingNavigation = trackPendingNavigation(router);

// document.title follows the active route's titleKey (player routes set their
// own title from the hydrated course). Re-applied on locale switches.
const translate = i18n.global.t as (key: string) => string;

const applyTitle = () => {
  const titleKey = router.currentRoute.value.meta.titleKey;
  document.title = titleKey ? `${translate(titleKey)} - AutoSlides` : "AutoSlides";
};

router.afterEach(applyTitle);
watch(i18n.global.locale, applyTitle);
