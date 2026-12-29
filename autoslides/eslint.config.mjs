import eslint from '@eslint/js';
import tseslint from 'typescript-eslint';

// Demo mode is a deletable add-on: all demo data/behavior lives in
// src/renderer/demo/, and production code must never statically import it (the
// dependency points inward — demo → shared/production). The single guarded
// dynamic import() in the renderer entry points is not a static import and is
// not flagged. Appended to every renderer boundary rule below.
const DEMO_IMPORT_BAN = {
  group: ['@renderer/demo', '@renderer/demo/*'],
  message: 'Production code must not import src/renderer/demo/. Demo wires itself via the override registry (@shared/overrideRegistry); deleting demo/ must leave the app working.',
};

// Domain-boundary helper: a feature domain may not import from sibling feature
// domains. Returns a no-restricted-imports rule that forbids every domain other
// than `self` and explicitly-allowed cross-domain edges (plus the demo ban).
// Must match the directories under src/renderer/features/ exactly — a domain
// missing here is silently unlinted.
const FEATURE_DOMAINS = ['agent', 'ai', 'cloudNotes', 'course', 'developer', 'download', 'export', 'lectures', 'platform', 'results', 'settings', 'video', 'webCapture', 'yanhe2'];
function featureBoundaryRule(self, allowed = []) {
  const allow = new Set([self, ...allowed]);
  const forbidden = FEATURE_DOMAINS.filter(d => !allow.has(d));
  return {
    'no-restricted-imports': ['error', {
      patterns: [
        ...forbidden.map(d => ({
          group: [`@features/${d}/*`, `@features/${d}`],
          message: `Feature domain '${self}' may not import from sibling domain '${d}'. Move shared code into @shared/* or whitelist the edge in eslint.config.mjs.`,
        })),
        DEMO_IMPORT_BAN,
      ],
    }],
  };
}

// Main process domain rule. Every domain may import @main/infra/* and
// @main/platform/* freely. Sibling domains are forbidden by default.
const MAIN_DOMAINS = ['video', 'extraction', 'ai', 'export', 'download'];
function mainDomainRule(self, allowed = []) {
  const allow = new Set([self, 'infra', 'platform', ...allowed]);
  const forbidden = [...MAIN_DOMAINS, 'platform', 'infra'].filter(d => !allow.has(d));
  return {
    'no-restricted-imports': ['error', {
      patterns: forbidden.map(d => ({
        group: [`@main/${d}/*`],
        message: `Main domain '${self}' may not import from sibling domain '${d}'.`,
      })),
    }],
  };
}

// Main-process network access goes through one module, `src/main/infra/http.ts`,
// which picks each request's route (direct, or the proxy Settings → Network →
// Proxy names for that host). A bare axios / fetch / http(s).request would skip
// the proxy settings and the campus-address rule. Type-only axios imports are
// fine. The two probes test one network card or address on purpose.
const MAIN_NETWORK_MESSAGE = 'Send main-process requests through @main/infra/http (httpClient, createHttpClient, httpFetch); it applies the proxy settings.';
const MAIN_NETWORK_BAN = [
  { selector: "ImportDeclaration[source.value='axios'][importKind!='type']", message: MAIN_NETWORK_MESSAGE },
  { selector: "CallExpression[callee.type='Identifier'][callee.name='fetch']", message: MAIN_NETWORK_MESSAGE },
  { selector: "CallExpression[callee.object.name='globalThis'][callee.property.name='fetch']", message: MAIN_NETWORK_MESSAGE },
  { selector: "CallExpression[callee.object.name='net'][callee.property.name=/^(fetch|request)$/]", message: MAIN_NETWORK_MESSAGE },
  { selector: "CallExpression[callee.object.name=/^https?$/][callee.property.name=/^(request|get)$/]", message: MAIN_NETWORK_MESSAGE },
];

// Yanhekt API requests go through src/main/platform/yanhekt/ (CbizClient +
// CbizEndpoints): no cbiz URL is written anywhere else in main. Exceptions:
// the Developer API console (sends what was typed), campus SSO (a CAS
// service URL, owner: do not touch), the intranet table and the catalog's
// host filter (names, not requests).
const CBIZ_MESSAGE = 'Ask Yanhekt through ApiClient / CbizEndpoints (src/main/platform/yanhekt/), not by URL.';
const CBIZ_BAN = [
  { selector: 'Literal[value=/cbiz\\.yanhekt\\.cn/]', message: CBIZ_MESSAGE },
  { selector: 'TemplateElement[value.raw=/cbiz\\.yanhekt\\.cn/]', message: CBIZ_MESSAGE },
];
// Yanhe 2.0 JSON goes through src/main/platform/yanhe2/ (`readYanhe2` /
// `writeYanhe2` on the path tables in yanhe2Http.ts), which takes the
// intranet route and keeps the bearer off redirects: no aita URL is written,
// and `YANHE2_ORIGIN` is not imported, anywhere else in main. Exceptions:
// the media proxy (`yanhe2Play.ts`, `devPlaybackUrl.ts`: files, not JSON),
// the Developer API console, campus SSO (owner: do not touch) and the
// intranet table (a host name).
const YANHE2_MESSAGE = 'Ask Yanhe 2.0 through Yanhe2Service / readYanhe2 (src/main/platform/yanhe2/), not by URL.';
const YANHE2_BAN = [
  { selector: 'Literal[value=/https?:\\/\\/aita\\.yanhekt\\.cn/]', message: YANHE2_MESSAGE },
  { selector: 'TemplateElement[value.raw=/https?:\\/\\/aita\\.yanhekt\\.cn/]', message: YANHE2_MESSAGE },
  { selector: "ImportSpecifier[imported.name='YANHE2_ORIGIN']", message: YANHE2_MESSAGE },
];
// Allowed to write a cbiz URL, an aita URL, or both (the last group gets only the network ban).
const CBIZ_ONLY_EXEMPT = ['src/main/platform/yanhekt/**', 'src/main/platform/yanhektCatalog.ts'];
const YANHE2_ONLY_EXEMPT = [
  'src/main/platform/yanhe2/**',
  'src/main/video/videoProxy/yanhe2Play.ts',
  'src/main/video/videoProxy/devPlaybackUrl.ts',
];
const API_HOSTS_EXEMPT = [
  'src/main/platform/devApiConsole.ts',
  'src/main/platform/campusSso/**',
  'src/main/platform/intranetMappingService.ts',
];
const MAIN_NETWORK_IGNORES = ['src/main/infra/http.ts', 'src/main/platform/intranetProbe.ts', 'src/main/platform/campusNetworkProbe.ts', '**/*.test.ts'];

export default tseslint.config(
  eslint.configs.recommended,
  ...tseslint.configs.recommended,
  {
    languageOptions: {
      ecmaVersion: 'latest',
      sourceType: 'module',
      globals: {
        // Browser globals
        window: 'readonly',
        document: 'readonly',
        navigator: 'readonly',
        console: 'readonly',
        setTimeout: 'readonly',
        setInterval: 'readonly',
        clearTimeout: 'readonly',
        clearInterval: 'readonly',
        requestAnimationFrame: 'readonly',
        cancelAnimationFrame: 'readonly',
        fetch: 'readonly',
        URL: 'readonly',
        URLSearchParams: 'readonly',
        Blob: 'readonly',
        File: 'readonly',
        FileReader: 'readonly',
        FormData: 'readonly',
        HTMLElement: 'readonly',
        HTMLVideoElement: 'readonly',
        HTMLCanvasElement: 'readonly',
        HTMLImageElement: 'readonly',
        Image: 'readonly',
        Worker: 'readonly',
        MessageChannel: 'readonly',
        structuredClone: 'readonly',
        crypto: 'readonly',
        performance: 'readonly',
        localStorage: 'readonly',
        sessionStorage: 'readonly',
        indexedDB: 'readonly',
        // Node.js globals
        process: 'readonly',
        __dirname: 'readonly',
        __filename: 'readonly',
        Buffer: 'readonly',
        global: 'readonly',
        module: 'readonly',
        require: 'readonly',
        exports: 'readonly',
      },
    },
    rules: {
      // Match previous ESLint 8 behavior - these were not errors before
      '@typescript-eslint/no-unused-vars': ['warn', { argsIgnorePattern: '^_', varsIgnorePattern: '^_', caughtErrorsIgnorePattern: '^_' }],
      '@typescript-eslint/no-explicit-any': 'off',
      '@typescript-eslint/no-unused-expressions': 'off',
      // Route all logging through createLogger (@shared/utils/logger or
      // @main/infra/logger), which gates debug/info to dev and tags namespaces.
      // The two logger modules and the always-on AI debug wrappers are exempted
      // below.
      'no-console': 'error',
    },
  },

  // Logging exemptions: the logger modules ARE the console boundary.
  {
    files: [
      'src/renderer/shared/utils/logger.ts',
      'src/main/infra/logger.ts',
      // Build/tooling scripts — console output is their intended UX.
      'scripts/**',
      'forge.config.ts',
      '*.config.{ts,mjs}',
    ],
    rules: { 'no-console': 'off' },
  },

  // ----------------------------------------------------------------------
  // Renderer feature-domain boundaries: a domain may not import from a
  // sibling domain unless the edge is whitelisted below.
  //
  // Whitelisted edges (current usage):
  //   video → course      (Course type in useSlideExtraction)
  //   download → video    (PlaybackData type in useTaskQueue)
  //   download → ai       (classifier callbacks injected into post-processing
  //                        pipeline ctx — shared/ cannot import from features/)
  //   settings → platform, ai (SettingsContext bundles useAuth/useCache/useAI*
  //                            composables for the LeftPanel tab children)
  //   cloudNotes → course (watchNotesStore keys watch notes by tabStore tab id)
  //   lectures → course   (lectureCourseMetaCache uses lookupCourseById)
  //   lectures → video    (useLocalLecturePlayer reuses hlsConfig +
  //                        useVideoErrorRecovery for the local dual player)
  //   yanhe2 → video      (useYanhe2Player reuses the same two for the
  //                        playback-only Yanhe 2.0 page)
  // ----------------------------------------------------------------------
  { files: ['src/renderer/features/video/**/*.{ts,vue}'],     rules: featureBoundaryRule('video',     ['course']) },
  { files: ['src/renderer/features/results/**/*.{ts,vue}'],   rules: featureBoundaryRule('results') },
  { files: ['src/renderer/features/developer/**/*.{ts,vue}'], rules: featureBoundaryRule('developer') },
  { files: ['src/renderer/features/download/**/*.{ts,vue}'],  rules: featureBoundaryRule('download',  ['video', 'course', 'ai']) },
  { files: ['src/renderer/features/agent/**/*.{ts,vue}'],     rules: featureBoundaryRule('agent') },
  { files: ['src/renderer/features/ai/**/*.{ts,vue}'],        rules: featureBoundaryRule('ai') },
  { files: ['src/renderer/features/export/**/*.{ts,vue}'],    rules: featureBoundaryRule('export') },
  { files: ['src/renderer/features/course/**/*.{ts,vue}'],    rules: featureBoundaryRule('course') },
  { files: ['src/renderer/features/settings/**/*.{ts,vue}'],  rules: featureBoundaryRule('settings',  ['platform', 'ai']) },
  { files: ['src/renderer/features/platform/**/*.{ts,vue}'],  rules: featureBoundaryRule('platform') },
  { files: ['src/renderer/features/webCapture/**/*.{ts,vue}'],rules: featureBoundaryRule('webCapture') },
  { files: ['src/renderer/features/yanhe2/**/*.{ts,vue}'],    rules: featureBoundaryRule('yanhe2',    ['video']) },
  { files: ['src/renderer/features/cloudNotes/**/*.{ts,vue}'],rules: featureBoundaryRule('cloudNotes', ['course']) },
  { files: ['src/renderer/features/lectures/**/*.{ts,vue}'],  rules: featureBoundaryRule('lectures',  ['course', 'video']) },

  // shared/ is foundational — it must not depend on features/ (one-way layering)
  // and must never import the deletable demo/ folder.
  {
    files: ['src/renderer/shared/**/*.{ts,vue}'],
    rules: {
      'no-restricted-imports': ['error', {
        patterns: [
          { group: ['@features/*', '@features'], message: 'shared/ is foundational; do not import from features/.' },
          DEMO_IMPORT_BAN,
        ],
      }],
    },
  },

  // Main process domain boundaries. Sibling domains are forbidden;
  // infra/ and platform/ are always allowed.
  { files: ['src/main/video/**/*.ts'],      rules: mainDomainRule('video') },
  { files: ['src/main/extraction/**/*.ts'], rules: mainDomainRule('extraction') },
  { files: ['src/main/ai/**/*.ts'],         rules: mainDomainRule('ai') },
  { files: ['src/main/export/**/*.ts'],     rules: mainDomainRule('export') },
  { files: ['src/main/download/**/*.ts'],   rules: mainDomainRule('download') },
  {
    files: ['src/main/infra/**/*.ts'],
    rules: {
      'no-restricted-imports': ['error', {
        patterns: [{ group: ['@main/video/*', '@main/extraction/*', '@main/ai/*', '@main/export/*', '@main/download/*', '@main/platform/*'],
                     message: 'infra/ is foundational; do not import from other main domains.' }],
      }],
    },
  },

  {
    files: ['src/main/**/*.ts', 'src/main.ts'],
    ignores: MAIN_NETWORK_IGNORES,
    rules: { 'no-restricted-syntax': ['error', ...MAIN_NETWORK_BAN] },
  },
  {
    files: ['src/main/**/*.ts', 'src/main.ts'],
    ignores: [...MAIN_NETWORK_IGNORES, ...CBIZ_ONLY_EXEMPT, ...YANHE2_ONLY_EXEMPT, ...API_HOSTS_EXEMPT],
    rules: { 'no-restricted-syntax': ['error', ...MAIN_NETWORK_BAN, ...CBIZ_BAN, ...YANHE2_BAN] },
  },
  {
    files: CBIZ_ONLY_EXEMPT,
    ignores: MAIN_NETWORK_IGNORES,
    rules: { 'no-restricted-syntax': ['error', ...MAIN_NETWORK_BAN, ...YANHE2_BAN] },
  },
  {
    files: YANHE2_ONLY_EXEMPT,
    ignores: MAIN_NETWORK_IGNORES,
    rules: { 'no-restricted-syntax': ['error', ...MAIN_NETWORK_BAN, ...CBIZ_BAN] },
  },

  {
    ignores: ['node_modules/**', '.vite/**', 'out/**', 'dist/**', 'vendor/**'],
  }
);
