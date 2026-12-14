import type { ForgeConfig } from '@electron-forge/shared-types';
import { VitePlugin } from '@electron-forge/plugin-vite';
import { FusesPlugin } from '@electron-forge/plugin-fuses';
import { FuseV1Options, FuseVersion } from '@electron/fuses';
import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { SLIDE_CLASSIFIER_RELEASE } from './src/main/ai/slideClassifierRelease';

// One sentence for every macOS privacy-protected location the output folder can
// live in (the default is ~/Downloads/AutoSlides). Tahoe's TCC refuses access
// without a prompt when the bundle cannot say why it wants the folder.
const FOLDER_USAGE =
  'AutoSlides saves and reads lecture videos and extracted slides in the output folder you choose.';

// Sparkle's SUPublicEDKey: the raw ed25519 public key of the update signing
// key, so Sparkle checks updates against the same key as the .sig files
// (scripts/sparkle.mjs signs the appcast archives with it).
function sparklePublicKey(): string {
  const keysFile = path.join(__dirname, 'src/main/download/updateSigningKeys.json');
  const { keys } = JSON.parse(fs.readFileSync(keysFile, 'utf8')) as { keys: { publicKey: string }[] };
  const der = crypto.createPublicKey(keys[0].publicKey).export({ format: 'der', type: 'spki' });
  return der.subarray(-32).toString('base64');
}

// The macOS code-signing identity (name or SHA-1 hash): $AUTOSLIDES_MAC_SIGN_IDENTITY
// in CI, else ~/.config/autoslides/mac-sign-identity.txt on a local Mac, else
// '-' (ad-hoc). See postPackage.
function macSignIdentity(): string {
  const fromEnv = process.env.AUTOSLIDES_MAC_SIGN_IDENTITY?.trim();
  if (fromEnv) return fromEnv;
  const file = path.join(os.homedir(), '.config/autoslides/mac-sign-identity.txt');
  const fromFile = fs.existsSync(file) ? fs.readFileSync(file, 'utf8').trim() : '';
  return fromFile || '-';
}

const SPARKLE_SCRIPT = path.join(__dirname, 'scripts/sparkle.mjs');
const SPARKLE_BRIDGE = path.join(__dirname, 'vendor/sparkle/sparkle_bridge.node');
// Written by generateAssets, shipped as Resources/THIRD-PARTY-NOTICES.txt.
const NOTICES_FILE = path.join(__dirname, 'vendor/notices/THIRD-PARTY-NOTICES.txt');

// Check if we're running in development mode (npm start)
const isDev = process.argv.some(arg => arg.includes('electron-forge-start'));

const config: ForgeConfig = {
  packagerConfig: {
    // app.asar holds only the Vite output (.vite/). sharp, libvips and the
    // Sparkle bridge ship as extraResource, outside the archive; the onnxruntime
    // and OpenCV wasm load from inside it.
    asar: {
      unpack: '**/*.node'
    },
    name: 'AutoSlides',
    executableName: process.platform === 'linux' ? 'autoslides' : 'AutoSlides',
    appBundleId: 'com.bitadmin.autoslides',
    appCategoryType: 'public.app-category.education',
    // `autoslides://course/<id>` and `autoslides://session/<id>` (@common/deepLink):
    // CFBundleURLTypes in Info.plist, before the postPackage re-sign. Windows and
    // Linux register the same scheme in electron-builder.yml.
    protocols: [{ name: 'AutoSlides Link', schemes: ['autoslides'] }],
    extendInfo: {
      NSDownloadsFolderUsageDescription: FOLDER_USAGE,
      NSDocumentsFolderUsageDescription: FOLDER_USAGE,
      NSDesktopFolderUsageDescription: FOLDER_USAGE,
      NSRemovableVolumesUsageDescription: FOLDER_USAGE,
      NSNetworkVolumesUsageDescription: FOLDER_USAGE,
      // In-place updates (download/macSparkleUpdater.ts). The app picks the
      // feed and decides when to check, so Sparkle never checks on its own
      // and there is no SUFeedURL.
      SUPublicEDKey: sparklePublicKey(),
      SUEnableAutomaticChecks: false,
      SUAutomaticallyUpdate: false,
      SUAllowsAutomaticUpdates: false,
    },
    icon: 'resources/img/icon', // Will use .icns on macOS, .ico on Windows
    // Leave ignore to Vite's .vite-only filter: vendor media tools and the
    // download cache must not also enter app.asar (extraResource copies once).
    // Include all necessary resources
    extraResource: [
      // postPackage selects which ONNX models to ship outside ASAR.
      // Tray icons for Keep Running in the Tray (platform/trayService.ts).
      'resources/tray',
      // Earlier terms of the course index, sealed and signed
      // (platform/courseIndex/). Git-ignored; `npm run index-bundle` fills it,
      // release.yml and make:mac:local run that first. Left out when absent (CI).
      ...(fs.existsSync(path.join(__dirname, 'vendor/course-index')) ? ['vendor/course-index'] : []),
      // The agent skill for the command line (repo `skills/`). The app copies
      // it under userData on launch for agents to link (cliInstall/skillBundle.ts).
      '../skills',
      // generateAssets adds the pinned FFmpeg bundle for the explicit
      // target. Do not pick a binary from the build host's node_modules.
      // Include sharp and its dependencies
      'node_modules/sharp',
      'node_modules/@img',
      'node_modules/detect-libc',
      'node_modules/semver'
    ]
  },
  rebuildConfig: {},
  hooks: {
    generateAssets: async (forgeConfig, platform, arch) => {
      execFileSync(process.execPath, [
        path.join(__dirname, 'scripts/media-tools.mjs'), 'prepare',
        '--platform', platform, '--arch', arch,
      ], { stdio: 'inherit' });
      const mediaRoot = path.join(__dirname, 'vendor/media-tools');
      // Licence texts of every npm package the app ships, plus libvips and
      // Sparkle (scripts/third-party-notices.mjs). Vite strips the licence
      // comments from the bundles, so this file is where they live.
      if (platform === 'darwin') {
        execFileSync(process.execPath, [SPARKLE_SCRIPT, 'prepare'], { stdio: 'inherit' });
      }
      execFileSync(process.execPath, [
        path.join(__dirname, 'scripts/third-party-notices.mjs'),
        '--out', NOTICES_FILE, '--platform', platform,
      ], { stdio: 'inherit' });
      const resources = forgeConfig.packagerConfig.extraResource ?? [];
      const existing = typeof resources === 'string' ? [resources] : resources;
      const extra = [
        ...existing.filter(resource => !resource.startsWith(mediaRoot + path.sep) && resource !== SPARKLE_BRIDGE && resource !== NOTICES_FILE),
        path.join(mediaRoot, `${platform}-${arch}`, 'media-tools'),
        NOTICES_FILE,
      ];
      // macOS in-place updates: pinned Sparkle plus the bridge the main
      // process loads from Contents/Resources. postPackage copies the
      // framework into Contents/Frameworks.
      // (Sparkle was prepared above, before the notices.)
      if (platform === 'darwin') {
        execFileSync(process.execPath, [SPARKLE_SCRIPT, 'build', '--arch', arch], { stdio: 'inherit' });
        extra.push(SPARKLE_BRIDGE);
      }
      forgeConfig.packagerConfig.extraResource = extra;
    },
    // Packager rewrites Info.plist after Electron's own ad-hoc signature and the
    // fuses plugin re-signs only the executable, which ships a bundle whose
    // signature is invalid ("Info.plist=not bound", identifier
    // com.github.Electron). macOS privacy protection then cannot attribute a
    // Downloads prompt or grant to the app and denies with EPERM. Re-sign the
    // whole bundle and refuse to ship one that fails strict verification.
    //
    // macSignIdentity() names a code-signing identity in the keychain search
    // list (the release workflow imports the project's self-signed
    // certificate; a local Mac has it in the login keychain). The same certificate on
    // every release keeps the app's designated requirement stable, so macOS
    // keeps folder grants and keychain access across updates. Without one, the
    // bundle is signed ad-hoc, whose identity changes every build. Neither
    // passes Gatekeeper; that needs a Developer ID and notarisation.
    //
    // No hardened runtime: library validation needs a Team ID, which neither
    // ad-hoc nor a self-signed certificate has, and would reject the unpacked
    // native modules.
    postPackage: async (_forgeConfig, { platform, arch, outputPaths }) => {
      for (const outputPath of outputPaths) {
        const appPath = path.join(outputPath, 'AutoSlides.app');
        const resources = platform === 'darwin'
          ? path.join(appPath, 'Contents/Resources')
          : path.join(outputPath, 'resources');
        const modelSource = path.join(__dirname, 'resources/models');
        const modelDest = path.join(resources, 'models');
        await fs.promises.mkdir(modelDest, { recursive: true });
        await fs.promises.cp(path.join(modelSource, 'licenses'), path.join(modelDest, 'licenses'), { recursive: true });
        await fs.promises.copyFile(path.join(modelSource, 'slide-detect-v1.onnx'), path.join(modelDest, 'slide-detect-v1.onnx'));
        if (process.env.AUTOSLIDES_BUNDLE_CLASSIFIER === '1') {
          const { filename } = SLIDE_CLASSIFIER_RELEASE;
          await fs.promises.copyFile(path.join(modelSource, filename), path.join(modelDest, filename));
        }
        execFileSync(process.execPath, [
          path.join(__dirname, 'scripts/media-tools.mjs'), 'verify',
          '--platform', platform, '--arch', arch,
          '--directory', path.join(resources, 'media-tools'),
        ], { stdio: 'inherit' });
        // Chromium's locale packs for languages the app has no UI in (~43 MiB
        // per target): keep English, Chinese, Japanese and Korean. On macOS this
        // must come before the re-sign below.
        execFileSync(process.execPath, [
          path.join(__dirname, 'scripts/chromium-locales.mjs'), 'trim',
          '--platform', platform, '--output', outputPath,
        ], { stdio: 'inherit' });
        if (platform === 'darwin') {
          // Electron's MIT licence and Chromium's notices come out beside the
          // .app, and the DMG ships only the .app: put them inside, before the
          // re-sign. (Windows and Linux installers take the whole folder.)
          for (const [from, to] of [['LICENSE', 'LICENSE.electron.txt'], ['LICENSES.chromium.html', 'LICENSES.chromium.html']]) {
            const source = path.join(outputPath, from);
            if (!fs.existsSync(source)) throw new Error(`postPackage: Electron's ${from} is missing next to the app`);
            fs.copyFileSync(source, path.join(resources, to));
          }
          // ditto keeps the framework's symlinks. The re-sign below covers it;
          // Sparkle only needs the new app's signature to be valid.
          const frameworks = path.join(appPath, 'Contents/Frameworks');
          execFileSync('ditto', [
            path.join(__dirname, 'vendor/sparkle/Sparkle.framework'),
            path.join(frameworks, 'Sparkle.framework'),
          ], { stdio: 'inherit' });
          const identity = macSignIdentity();
          // No secure timestamp: that comes from Apple's timestamp service,
          // for Apple-issued certificates only.
          execFileSync('codesign', ['--force', '--deep', '--timestamp=none', '--sign', identity, appPath], { stdio: 'inherit' });
          if (identity !== '-') {
            // The designated requirement in the build log: it must name the
            // same certificate hash from release to release.
            execFileSync('codesign', ['--display', '--requirements', '-', appPath], { stdio: 'inherit' });
          }
          execFileSync('codesign', ['--verify', '--deep', '--strict', '--verbose=2', appPath], { stdio: 'inherit' });
        }
      }
    },
  },
  makers: [
    // Installers come from electron-builder on top of the packaged app
    // (electron-builder.yml): `npm run make:mac` (DMG), `make:win` (NSIS), `make:linux`.
  ],
  plugins: [
    new VitePlugin({
      // `build` can specify multiple entry builds, which can be Main process, Preload scripts, Worker process, etc.
      // If you are familiar with Vite configuration, it will look really familiar.
      build: [
        {
          // `entry` is just an alias for `build.lib.entry` in the corresponding file of `config`.
          entry: 'src/main.ts',
          config: 'vite.main.config.ts',
          target: 'main',
        },
        {
          entry: 'src/preload/index.ts',
          config: 'vite.preload.config.ts',
          target: 'preload',
        },
        {
          entry: 'src/guestCapturePreload.ts',
          config: 'vite.guestPreload.config.ts',
          target: 'preload',
        },
        {
          entry: 'src/guestSsoPreload.ts',
          config: 'vite.guestPreload.config.ts',
          target: 'preload',
        },
        {
          entry: 'src/guestMenuPreload.ts',
          config: 'vite.guestPreload.config.ts',
          target: 'preload',
        },
      ],
      renderer: [
        {
          name: 'main_window',
          config: 'vite.renderer.config.ts',
        },
      ],
    }),
    // Fuses are used to enable/disable various Electron functionality
    // at package time, before code signing the application
    // Only include during packaging to avoid plugin conflict with VitePlugin during dev
    ...(!isDev ? [new FusesPlugin({
      version: FuseVersion.V1,
      [FuseV1Options.RunAsNode]: false,
      [FuseV1Options.EnableCookieEncryption]: true,
      [FuseV1Options.EnableNodeOptionsEnvironmentVariable]: false,
      [FuseV1Options.EnableNodeCliInspectArguments]: false,
      [FuseV1Options.EnableEmbeddedAsarIntegrityValidation]: true,
      [FuseV1Options.OnlyLoadAppFromAsar]: true,
    })] : []),
  ],
};

export default config;
