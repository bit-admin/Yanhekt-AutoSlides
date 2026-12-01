// Automated demo-mode screenshots via Playwright (Electron).
//
//   npm run package        # once, to produce .vite/ (re-run when app code changes)
//   npm run screenshots    # drives the unpackaged build in demo mode, writes PNGs
//   node scripts/screenshots.mjs --only pdfmaker   # just that view
//
// We launch the UNPACKAGED Forge build (local electron + .vite/build/main.cjs):
// the packaged .app disables the EnableNodeCliInspectArguments / RunAsNode fuses,
// which Playwright's _electron needs, so it cannot attach to the packaged binary.
// Fuses only apply to packaged builds, so the unpackaged launch works.

import { _electron as electron } from 'playwright'
import electronPath from 'electron'
import { fileURLToPath } from 'node:url'
import { existsSync, mkdirSync, writeFileSync, readFileSync, statSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import path from 'node:path'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const projectRoot = path.resolve(__dirname, '..')        // autoslides/
const mainEntry = path.join(projectRoot, '.vite', 'build', 'main.cjs')
const outDir = path.join(projectRoot, 'out', 'screenshots')  // autoslides/out (gitignored)

// Capture mode:
//   native  — macOS only. Captures the real window (traffic lights, rounded
//             corners, drop shadow) via `screencapture -l<windowID>`. Needs
//             Screen Recording permission; falls back to web mode on failure.
//   web     — Playwright page.screenshot (web contents only, no window chrome).
// Default: native on macOS, web elsewhere. Override with --native / --no-native
// (--no-chrome is kept as an alias for --no-native).
const forceNative = process.argv.includes('--native')
const forceWeb = process.argv.includes('--no-native') || process.argv.includes('--no-chrome')
if (forceNative && process.platform !== 'darwin') {
  console.warn('  ⚠ --native is macOS-only; using web capture on this platform.')
}
const macChrome = process.platform === 'darwin' && !forceWeb // native unless explicitly disabled
console.log(`  capture mode: ${macChrome ? 'native (macOS window chrome)' : 'web (page contents)'}`)

// --only <a,b> limits the run to those steps. The demo builds its dates from
// "now", so every capture differs slightly run to run — when only one image
// needs refreshing, this keeps the other fifty out of the diff.
const onlyArg = process.argv.find((a) => a.startsWith('--only'))
const only = onlyArg
  ? new Set(
      (onlyArg.includes('=') ? onlyArg.split('=')[1] : process.argv[process.argv.indexOf(onlyArg) + 1] || '')
        .split(',')
        .map((v) => v.trim())
        .filter(Boolean),
    )
  : null
if (only) console.log(`  only: ${[...only].join(', ')}`)

if (!existsSync(mainEntry)) {
  console.error(`\n✗ Build not found: ${mainEntry}\n  Run "npm run package" first (it produces .vite/), then "npm run screenshots".\n`)
  process.exit(1)
}

mkdirSync(outDir, { recursive: true })

const captured = []
const skipped = []
// Per-settings-tab section geometry (CSS px, relative to the captured tab-content
// top), written to sections.json so process-docs.mjs can split the long settings
// screenshots at live-DOM section boundaries instead of hardcoded pixel rows.
const sectionsManifest = {}
let yuketangGuestHidden = false

async function main() {
  const app = await electron.launch({
    executablePath: electronPath,
    args: [mainEntry],
    cwd: projectRoot,
    env: { ...process.env, DEMO_MODE: '1' },
  })

  const win = await app.firstWindow()
  await win.waitForLoadState('domcontentloaded')

  // Match the app's real default window size (main.ts: width 1440, height 900)
  // so captures reflect what users actually see — a narrower window clips
  // multi-line course cards and wraps toolbars that fit at the real width.
  try {
    const bw = await app.browserWindow(win)
    await bw.evaluate((w) => { w.setContentSize(1440, 900); w.center() })
  } catch (e) {
    console.warn('  (could not resize window):', e.message)
  }

  // Let demo auto-login + initial fetch settle.
  await win.waitForSelector('.nav-item', { timeout: 20000 })
  await win.waitForTimeout(800)

  // Best-effort: dismiss the onboarding overlay if it somehow appears (demo
  // mode suppresses it in App.vue, but stay defensive).
  if (await win.locator('.onboarding-overlay').count()) {
    await win.keyboard.press('Escape').catch(() => {})
    const skip = win.locator('.onboarding-overlay button', { hasText: /skip|finish|done|完成|跳过/i })
    if (await skip.count()) await skip.last().click().catch(() => {})
    await win.waitForTimeout(500)
  }

  // --- helpers -------------------------------------------------------------
  let chromeFailed = false

  // Capture the real native window (incl. traffic lights + shadow) via macOS
  // screencapture; returns true on success.
  const captureNativeWindow = async (page, file) => {
    const bw = await app.browserWindow(page)
    await bw.evaluate((w) => { if (!w.isVisible()) w.show(); w.focus() })
    await page.waitForTimeout(300)
    const sourceId = await bw.evaluate((w) => w.getMediaSourceId()) // "window:<id>:0"
    const winId = sourceId.split(':')[1]
    // No -o → include the drop shadow (transparent margins) for a polished look.
    execFileSync('screencapture', ['-x', `-l${winId}`, file], { stdio: 'ignore' })
    if (!existsSync(file) || statSync(file).size < 4000) throw new Error('blank/empty capture')
    return true
  }

  const shot = async (name, page = win) => {
    const file = path.join(outDir, `${name}.png`)
    if (macChrome && !chromeFailed) {
      try {
        await captureNativeWindow(page, file)
        captured.push(name)
        console.log(`  ✓ ${name}.png (native)`)
        return
      } catch (e) {
        chromeFailed = true
        console.warn(`  ⚠ native capture failed (${e.message}); falling back to page screenshots.`)
        console.warn('    Grant Screen Recording permission to your terminal to capture window chrome.')
      }
    }
    await page.screenshot({ path: file })
    captured.push(name)
    console.log(`  ✓ ${name}.png`)
  }

  const step = async (name, fn) => {
    if (only && !only.has(name)) return
    try {
      await fn()
    } catch (e) {
      skipped.push(`${name} — ${e.message}`)
      console.warn(`  ⚠ skipped ${name}: ${e.message}`)
    }
  }

  // nav items in the left sidebar: 0 = Home, 1 = Live, 2 = Recorded
  const clickNav = async (i) => {
    await win.locator('.nav-item').nth(i).click()
    await win.waitForTimeout(1200)
  }

  // Navigate the main window to a left-panel Workspace page (slides-review /
  // lectures) via the demo-only hook, then wait for it to render. These
  // pages take over the main window (right panel hidden).
  const gotoWorkspace = async (target, readySelector) => {
    await win.evaluate((t) => window.__demoNavigate?.(t), target)
    if (readySelector) await win.waitForSelector(readySelector, { timeout: 8000 })
    await win.waitForTimeout(900)
  }

  // Every playback tab and every page stays mounted; a hidden one is only
  // `opacity: 0`, which Playwright still counts as visible. Scope to the shown one.
  const ACTIVE_TAB = '[data-tab="playback"]:not(.mode-hidden)'
  const shownPage = (mode) => `[data-tab="info"]:not(.mode-hidden) [data-mode="${mode}"]:not(.mode-hidden)`

  // --- main window views ---------------------------------------------------
  await step('home', async () => {
    await clickNav(0)
    await win.waitForTimeout(800)
    await shot('home')
  })

  await step('tasklist', async () => {
    await clickNav(0)
    await win.locator('.view-switcher .view-tab').nth(0).click() // Task tab
    await win.waitForSelector('[data-task-id]', { timeout: 6000 })
    await win.waitForTimeout(500)
    await shot('tasklist')
  })

  await step('downloads', async () => {
    await win.locator('.view-switcher .view-tab').nth(1).click() // Download tab
    await win.waitForSelector('[data-download-id]', { timeout: 6000 })
    await win.waitForTimeout(500)
    await shot('downloads')
    await win.locator('.view-switcher .view-tab').nth(0).click() // back to Task
  })

  await step('live', async () => {
    await clickNav(1)
    // Scope to the visible mode container — live/recorded are both mounted.
    await win.locator('[data-mode="live"] .course-card').first().waitFor({ state: 'visible', timeout: 8000 })
    await win.waitForTimeout(600)
    await shot('live')
  })

  await step('recorded', async () => {
    await clickNav(2)
    await win.locator('[data-mode="recorded"] .course-card').first().waitFor({ state: 'visible', timeout: 8000 })
    await win.waitForTimeout(600)
    await shot('recorded')
  })

  await step('session', async () => {
    // From the recorded grid, open the first course → session list.
    await clickNav(2)
    await win.locator('[data-mode="recorded"] .course-card').first().waitFor({ state: 'visible', timeout: 8000 })
    await win.locator('[data-mode="recorded"] .course-card').first().click()
    await win.waitForSelector('.session-item', { timeout: 8000 })
    await win.waitForTimeout(600)
    await shot('session')
  })

  await step('playback', async () => {
    // Recorded → (open a course if on the grid) → play first session → dual demo.
    await clickNav(2)
    await win.waitForTimeout(600)
    const card = win.locator('[data-mode="recorded"] .course-card').first()
    if (await card.isVisible().catch(() => false)) {
      await card.click()
    }
    await win.waitForSelector('.session-item', { timeout: 8000 })
    await win.locator('.session-item').first().click()
    await win.waitForSelector('.video-content', { timeout: 12000 })
    await win.waitForTimeout(1500)
    await shot('playback')
  })

  // Single-stream "Screen recording" view with the populated slide gallery.
  await step('playback-screen', async () => {
    // Continue from the playback step (dual view is up). Switch the stream
    // selector to the screen recording → single-stream view reveals the gallery.
    await win.locator(`${ACTIVE_TAB} .stream-selector select`).selectOption('screen')
    await win.waitForSelector(`${ACTIVE_TAB} .slide-gallery .gallery-grid .slide-thumbnail`, { timeout: 8000 })
    await win.waitForTimeout(800)
    // Bring the gallery into view (it sits below the video in the window).
    await win.locator(`${ACTIVE_TAB} .slide-gallery`).scrollIntoViewIfNeeded().catch(() => {})
    await win.waitForTimeout(500)
    await shot('playback-screen')
  })

  // Audio Source popover with the classroom mic (demo's stand-in track).
  await step('playback-audio', async () => {
    const video = win.locator(`${ACTIVE_TAB} .video-content`).first()
    await video.hover()
    const audio = win.locator(`${ACTIVE_TAB} button[aria-label="Audio Source"]`).first()
    await audio.click()
    await win.waitForSelector(`${ACTIVE_TAB} .dual-audio-popover`, { timeout: 6000 })
    await win.waitForTimeout(400)
    await shot('playback-audio')
    await audio.click().catch(() => {})
  })

  // Obsidian / Notion watch notes: no editor, the append queue instead (kept
  // slides with thumbnails, appended / appending / queued, Pause / Resume).
  // The demo hook reseeds the open watch tab for that provider; nothing is
  // written anywhere. Always switched back to Obsidian, even on failure.
  const shotExternalNotes = async (provider, name) => {
    try {
      await win.evaluate((p) => window.__demoSetWatchNotesProvider?.(p), provider)
      const notesTab = win.locator('.view-switcher .view-tab', { hasText: /notes/i })
      await notesTab.waitFor({ state: 'visible', timeout: 8000 })
      await notesTab.click()
      await win.waitForSelector('.external-note-panel .en-row .en-thumb img', { timeout: 8000 })
      await win.waitForTimeout(800)
      await shot(name)
    } finally {
      await win.evaluate(() => window.__demoSetWatchNotesProvider?.('obsidian')).catch(() => {})
      await win.locator('.view-switcher .view-tab').nth(0).click().catch(() => {}) // back to Task
    }
  }

  await step('watch-notes-obsidian', () => shotExternalNotes('obsidian', 'watch-notes-obsidian'))
  await step('watch-notes-notion', () => shotExternalNotes('notion', 'watch-notes-notion'))

  await step('search', async () => {
    const input = win.locator('.nav-search-input')
    await input.click()
    await input.fill('Analysis')
    await input.press('Enter')
    await win.waitForTimeout(1500)
    await shot('search')
  })

  // The same query in the Yanhe 2.0 catalogue (third mode), then back to Recorded.
  await step('search-yanhe2', async () => {
    const page = shownPage('search')
    await win.locator(`${page} .mode-pill`).nth(2).click()
    await win.waitForSelector(`${page} .course-card`, { timeout: 8000 })
    await win.waitForTimeout(600)
    await shot('search-yanhe2')
    await win.locator(`${page} .mode-pill`).nth(1).click()
  })

  // Empty the sidebar search box so the query doesn't sit in every later shot.
  await win.locator('.nav-search-input').fill('').catch(() => {})

  // --- Yanhe 2.0 (demoYanhe2.ts: this week's timetable, server slides, transcript)
  await step('yanhe2-calendar', async () => {
    const page = shownPage('yanhe2-calendar')
    await gotoWorkspace('yanhe2-calendar', `${page} .mode-switch`)
    // All Courses: today's periods across campus (a weekend day has none).
    await win.waitForSelector(`${page} .sections`, { timeout: 8000 })
    await win.waitForTimeout(500)
    await shot('yanhe2-calendar-day')
    // My Courses: this week's timetable.
    await win.locator(`${page} .mode-pill`).nth(1).click()
    await win.waitForSelector(`${page} .timetable`, { timeout: 8000 })
    await win.waitForTimeout(500)
    await shot('yanhe2-calendar-week')
    await win.locator(`${page} .mode-pill`).nth(0).click()
  })

  // Curriculum grid → one course's sessions (watched, live, upcoming rows).
  const openYanhe2Course = async () => {
    const page = shownPage('yanhe2-curriculum')
    await gotoWorkspace('yanhe2-curriculum', null)
    const card = win.locator(`${page} .course-card`, { hasText: 'Functional Analysis' })
    if (await card.isVisible().catch(() => false)) await card.click()
    await win.waitForSelector(`${page} .session-item`, { timeout: 8000 })
    await win.waitForTimeout(500)
    return page
  }

  await step('yanhe2-curriculum', async () => {
    const page = shownPage('yanhe2-curriculum')
    await gotoWorkspace('yanhe2-curriculum', null)
    const back = win.locator(`${page} .back-btn`)
    if (await back.isVisible().catch(() => false)) await back.click()
    await win.waitForSelector(`${page} .course-card`, { timeout: 8000 })
    await win.waitForTimeout(500)
    await shot('yanhe2-curriculum')
    await openYanhe2Course()
    await shot('yanhe2-sessions')
  })

  // Yanhe 2.0 player on Server Slides, then the transcript view.
  await step('yanhe2-playback', async () => {
    const page = await openYanhe2Course()
    await win.locator(`${page} .session-item.playable`).last().click()
    await win.waitForSelector(`${ACTIVE_TAB} .slide-gallery .gallery-grid .slide-thumbnail`, { timeout: 10000 })
    await win.waitForTimeout(900)
    await win.locator(`${ACTIVE_TAB} .slide-gallery`).scrollIntoViewIfNeeded().catch(() => {})
    await shot('yanhe2-playback')
    // Gallery switch: Slide Extraction, Server Slides, Transcript.
    await win.locator(`${ACTIVE_TAB} .slide-gallery .mode-pill`).nth(2).click()
    await win.waitForSelector(`${ACTIVE_TAB} .transcript-wrap`, { timeout: 8000 })
    await win.waitForTimeout(600)
    await shot('yanhe2-transcript')
    await win.locator(`${ACTIVE_TAB} .slide-gallery .mode-pill`).nth(1).click().catch(() => {})
  })

  // The Yanhe 2.0 account section of the user menu, opened (signed in, profile line).
  await step('user-menu-yanhe2', async () => {
    await win.evaluate(() => window.__demoNavigate?.('home'))
    await win.locator('.user-info .user-banner').click()
    await win.waitForSelector('.user-menu-expanded', { timeout: 6000 })
    await win.locator('.user-menu-expanded .yanhe2-trigger').click()
    await win.waitForSelector('.user-menu-expanded .yanhe2-body', { timeout: 4000 })
    await win.waitForTimeout(400)
    await shot('user-menu-yanhe2')
    await win.locator('.user-info .user-banner').click()
    await win.waitForSelector('.user-menu-expanded', { state: 'detached', timeout: 4000 }).catch(() => {})
  })

  // --- settings page -------------------------------------------------------
  // Settings is now a full-width Workspace page (no longer a modal). We capture it
  // exactly like the old modal: the WHOLE settings card (header + tab bar + content
  // + Save/Cancel footer) as one "long screenshot". The full-width page is narrowed
  // to a modal-like card width for the shot, its body scroll cap is lifted so the
  // whole tab renders, and the page height is freed so the footer trails the
  // content. Section geometry is recorded relative to the captured page top (so it
  // accounts for the header+tabs offset), letting process-docs split the long tabs.
  // Match SettingsPage `.settings-body { max-width: 720px }` so model-row
  // controls (e.g. slide-classifier-v1 + two buttons) stay on one line.
  const SETTINGS_CARD_WIDTH = 720
  const expandSettings = () => win.evaluate((cardW) => {
    // position:fixed lifts the page out of the layout's overflow:hidden ancestors
    // (.content-area/.layout/.app) so the full long card — including the footer
    // below the fold — renders instead of being clipped to the dark window bg.
    // This mirrors how the old modal escaped clipping via its fixed overlay.
    const page = document.querySelector('.settings-page')
    if (page) Object.assign(page.style, {
      position: 'fixed', top: '0', left: '0', zIndex: '9999',
      width: `${cardW}px`, height: 'auto', maxHeight: 'none',
    })
    const body = document.querySelector('.settings-page .settings-body')
    if (body) Object.assign(body.style, { overflow: 'visible', maxHeight: 'none', height: 'auto', flex: 'none' })
  }, SETTINGS_CARD_WIDTH)

  // Record each .advanced-setting-section's geometry relative to the .settings-page
  // top, so the docs pipeline can crop the long tabs into per-step sub-images.
  const recordSections = (name) => win.evaluate((tabName) => {
    const page = document.querySelector('.settings-page')
    if (!page) return null
    const pRect = page.getBoundingClientRect()
    const visible = [...page.querySelectorAll('.settings-body .tab-content')]
      .find((el) => el.offsetParent !== null) // the v-show-visible tab
    const sections = [...(visible?.querySelectorAll('.advanced-setting-section') || [])].map((s) => {
      const r = s.getBoundingClientRect()
      return {
        title: (s.querySelector('h4')?.textContent || '').trim(),
        top: Math.round(r.top - pRect.top),
        bottom: Math.round(r.bottom - pRect.top),
      }
    })
    const labels = [...(visible?.querySelectorAll('.setting-label') || [])].map((el) => {
      const r = el.getBoundingClientRect()
      return {
        title: (el.textContent || '').trim(),
        top: Math.round(r.top - pRect.top),
      }
    })
    return { tabName, width: Math.round(pRect.width), height: Math.round(pRect.height), dpr: window.devicePixelRatio, sections, labels }
  }, name)

  const shotSettings = async (name) => {
    const file = path.join(outDir, `${name}.png`)
    const geom = await recordSections(name)
    if (geom) sectionsManifest[name] = geom
    // captureBeyondViewport (Playwright default for element shots) grabs the full
    // expanded card even when it's taller than the window.
    await win.locator('.settings-page').screenshot({ path: file })
    captured.push(name)
    console.log(`  ✓ ${name}.png (settings page, web)`)
  }

  // Undo expandSettings' inline styles. Critical: the fixed/z-index:9999 card
  // otherwise covers the whole window, so the sidebar nav can't be clicked to
  // leave Settings.
  const resetSettings = () => win.evaluate(() => {
    document.querySelector('.settings-page')?.removeAttribute('style')
    document.querySelector('.settings-page .settings-body')?.removeAttribute('style')
  })

  await step('settings', async () => {
    // The Settings page takes over the main window (right panel hidden).
    await gotoWorkspace('settings', '.settings-page .settings-segment')
    await win.waitForTimeout(500)

    const tabs = [
      ['advanced-general', 0],
      ['advanced-image', 1],
      ['advanced-playback', 2],
      ['advanced-network', 3],
      ['advanced-ai', 4],
    ]
    for (const [name, idx] of tabs) {
      try {
        await win.locator('.settings-segment-btn').nth(idx).click()
        await win.waitForTimeout(400)
        await expandSettings()
        await win.waitForTimeout(350)
        await shotSettings(name)
      } catch (e) {
        skipped.push(`${name} — ${e.message}`)
        console.warn(`  ⚠ skipped ${name}: ${e.message}`)
      }
    }

    // The AI tab has two classifier modes — advanced-ai.png above is LLM (the
    // default); also capture the ML variant. The classifier-mode toggle is the
    // tab's first .mode-toggle; its 2nd .mode-btn is "ML".
    try {
      await win.locator('.settings-segment-btn').nth(4).click() // AI tab
      await win.waitForTimeout(300)
      await win.locator('#settings-panel-ai .mode-toggle').first().locator('.mode-btn').nth(1).click()
      await win.waitForTimeout(400)
      await expandSettings()
      await win.waitForTimeout(350)
      await shotSettings('advanced-ai-ml')
    } catch (e) {
      skipped.push(`advanced-ai-ml — ${e.message}`)
      console.warn(`  ⚠ skipped advanced-ai-ml: ${e.message}`)
    }

    // Add-ons tab, once per external notes provider (each shows its own setup
    // plus the Tools and command-line sections). The row is Off, Obsidian, Notion. Picking a provider only edits the unsaved
    // buffer; leaving Settings below discards it.
    for (const [name, provider] of [['advanced-addons-obsidian', 'Obsidian'], ['advanced-addons-notion', 'Notion']]) {
      try {
        await resetSettings()
        await win.locator('.settings-segment-btn', { hasText: /^Add-ons$/i }).click()
        await win.waitForTimeout(300)
        await win.locator('[aria-labelledby="settings-addons-provider"] .mode-btn', { hasText: provider }).click()
        await win.waitForTimeout(400)
        await expandSettings()
        await win.waitForTimeout(350)
        await shotSettings(name)
      } catch (e) {
        skipped.push(`${name} — ${e.message}`)
        console.warn(`  ⚠ skipped ${name}: ${e.message}`)
      }
    }

    // Restore the page's normal layout (drop the fixed capture styles) before
    // navigating away, else the full-window card blocks the sidebar nav.
    await resetSettings()
    // Leave Settings (discards the buffered demo edits) so it doesn't sit over
    // later steps; the next step re-navigates anyway.
    await clickNav(0)
    await win.waitForTimeout(300)
  })

  // --- first-run onboarding wizard (web element shots, like settings) ------
  // Onboarding is first-run-only and suppressed in demo mode, so App.vue exposes
  // a demo-only window.__demoSetOnboarding(bool, kind?) toggle. Each step is
  // captured as a transparent-background element shot of the 460px card.
  await step('onboarding', async () => {
    await clickNav(0)
    await win.evaluate(() => window.__demoSetOnboarding?.(true, 'first-run'))
    await win.waitForSelector('.onboarding-card', { timeout: 6000 })
    // Transparent backdrop (drop the dark overlay + blur) so omitBackground
    // gives clean rounded-corner cards, matching the settings-modal treatment.
    const clearBackdrop = () => win.evaluate(() => {
      const ov = document.querySelector('.onboarding-overlay')
      if (ov) { ov.style.background = 'transparent'; ov.style.backdropFilter = 'none' }
    })
    await clearBackdrop()
    const shotCard = async (name) => {
      // The pointer stays where the last Next click landed; move it off the
      // card so that button is not captured in its hover shade.
      await win.mouse.move(1, 1)
      await win.waitForTimeout(300)
      await win.locator('.onboarding-card').screenshot({ path: path.join(outDir, `${name}.png`), omitBackground: true })
      captured.push(name)
      console.log(`  ✓ ${name}.png (onboarding, web)`)
    }
    // Opening legal notice (still saved as onboarding-welcome), then the 6
    // config steps (output, connection, audio, AI, Course Sync, sign-in), then
    // the All Set card.
    await shotCard('onboarding-welcome')
    await win.locator('.legal-accept').click() // Agree and Continue → output
    const steps = [
      'onboarding-output',
      'onboarding-connection',
      'onboarding-audio',
      'onboarding-ai',
      'onboarding-course-sync',
      'onboarding-signin',
    ]
    for (const name of steps) {
      await win.waitForSelector('.onboarding-body', { timeout: 4000 })
      if (name === 'onboarding-signin') {
        // Unsigned form (with Remember Password / Auto Sign In), then the
        // embedded SMS panel, then the signed-in ready row. SMS is hosted inside
        // SignInModal (embedded) — same shared smsChallenge.
        await win.evaluate(() => {
          window.__demoSetSmsChallenge?.(null)
          window.__demoSetLoggedIn?.(false)
        })
        await win.waitForSelector('.signin-embed .sso-form', { timeout: 4000 })
        await shotCard('onboarding-signin')
        await win.evaluate(() => window.__demoSetSmsChallenge?.({
          challengeId: 'demo-sms',
          phoneHint: '138****8000',
          expiresAt: Date.now() + 300000,
        }))
        await win.waitForSelector('.signin-embed .sms-panel', { timeout: 4000 })
        await shotCard('onboarding-signin-sms')
        await win.evaluate(() => {
          window.__demoSetSmsChallenge?.(null)
          window.__demoSetLoggedIn?.(true)
        })
        await win.waitForSelector('.signin-ready-row', { timeout: 4000 })
        await shotCard('onboarding-signin-ready')
      } else {
        await shotCard(name)
      }
      await win.locator('.onboarding-footer .btn--primary').click()
    }
    await win.waitForSelector('.allset-hero', { timeout: 4000 })
    await shotCard('onboarding-done')
    await win.evaluate(() => window.__demoSetOnboarding?.(false))
    await win.waitForSelector('.onboarding-card', { state: 'detached', timeout: 4000 }).catch(() => {})

    // What's New opens on the same legal notice; only the lead line differs.
    await win.evaluate(() => window.__demoSetOnboarding?.(true, 'whats-new'))
    await win.waitForSelector('.onboarding-card[data-onboarding-kind="whats-new"]', { timeout: 6000 })
    await clearBackdrop()
    await shotCard('onboarding-whats-new')
    await win.evaluate(() => window.__demoSetOnboarding?.(false))
    await win.waitForSelector('.onboarding-card', { state: 'detached', timeout: 4000 }).catch(() => {})
  })

  // --- main-window Tools and Workspace pages -------------------------------
  const captureTool = async (name, label, target, readySelector) => {
    const wasEnabled = await win.evaluate(async () => {
      const { showToolsButton } = await window.electronAPI.config.get()
      if (!showToolsButton) await window.electronAPI.config.setShowToolsButton(true)
      return showToolsButton
    })
    try {
      const tools = win.locator('nav[aria-labelledby="tools-nav-label"]')
      await tools.getByRole('button', { name: label, exact: true }).click()
      await win.waitForSelector(`[data-mode="${target}"]:not(.mode-hidden) ${readySelector}`)
      await win.waitForSelector('.layout > .right-panel.collapsed')
      // The guest is a native view that CSS cannot hide, and the live Yuketang
      // site can show a login QR in it. Take no capture of that page: the flag
      // stays false and process-docs keeps the existing docs image.
      if (target !== 'yuketang') await shot(name)
    } finally {
      // Keep the extra nav rows out of later captures unless already enabled.
      await win.evaluate(async (enabled) => {
        window.__demoNavigate?.('home')
        if (!enabled) await window.electronAPI.config.setShowToolsButton(false)
      }, wasEnabled)
    }
  }

  await step('tools-webcapture', () => captureTool('tools-webcapture', 'Web Capture', 'webcapture', '.guest-surface'))
  await step('tools-yuketang', () => captureTool('tools-yuketang', 'Yuketang', 'yuketang', '.guest-surface'))

  // Slides Review: folder list → image grid → may_be_slide_edit preview → crop
  // mode (demo data; reads no real files).
  await step('results', async () => {
    const page = shownPage('slides-review')
    await gotoWorkspace('slides-review', `${page} .folder-list`)
    await shot('results-folders')

    // Open the "rich" folder: Functional Analysis week 9. With Group by Course
    // on, a row shows only the lecture title (the course is the group header).
    await win.locator(`${page} .folder-item`, { hasText: 'Orthonormal Bases' }).first().click()
    await win.waitForSelector(`${page} .results-grid`, { timeout: 8000 })
    await win.waitForTimeout(700)
    await shot('results-grid')

    // Open the may_be_slide_edit item's preview, then enter crop mode.
    const editItem = win.locator('.result-item:has(.reason-ai_filtered_edit)').first()
    await editItem.locator('.item-preview-btn').click()
    await win.waitForSelector('.preview-modal', { timeout: 8000 })
    await win.waitForTimeout(500)
    await shot('results-preview')

    await win.locator('.preview-actions .preview-action-btn').first().click() // Crop
    await win.waitForSelector('.crop-selection', { timeout: 8000 })
    await win.waitForTimeout(500)
    await shot('results-crop')

    // Dismiss the preview/crop modal before the next step (the Slides page has
    // no Escape handler — use the modal's close button).
    await win.locator('.preview-close-btn').click()
    await win.waitForTimeout(300)
  })

  // Slides Select mode: blue folder selection + the active export bar
  // (PDF/PPTX). The results step above left the page inside a folder, so go
  // back to the folder list first.
  await step('pdfmaker', async () => {
    const page = shownPage('slides-review')
    const back = win.locator(`${page} .results-window .back-btn`)
    if (await back.count()) await back.click()
    await win.waitForSelector(`${page} .folder-list`, { timeout: 8000 })
    await win.locator(`${page} .edit-btn`).click() // "Select"
    await win.locator(`${page} .folder-item`, { hasText: 'Orthonormal Bases' }).first().click()
    await win.locator(`${page} .folder-item`, { hasText: 'Riesz' }).first().click()
    await win.waitForTimeout(500)
    await shot('pdfmaker')
    // Leave Select mode so later steps see the default page state.
    await win.locator(`${page} .edit-btn`).click()
  })

  // Clone Slides from Link dialog (Share Slides' other half), empty.
  await step('clone-slides', async () => {
    const page = shownPage('slides-review')
    await gotoWorkspace('slides-review', `${page} .folder-list`)
    await win.locator(`${page} button`, { hasText: 'Clone Slides from Link' }).click()
    await win.waitForSelector('.clone-box', { timeout: 6000 })
    await win.waitForTimeout(400)
    await shot('clone-slides')
    await win.keyboard.press('Escape')
    await win.waitForSelector('.clone-box', { state: 'detached', timeout: 4000 }).catch(() => {})
  })

  // Lectures Workspace: library poster wall → course hero → local dual player
  // with the Emby-style slide strip (timeline cues from demo sidecars).
  await step('lectures', async () => {
    await gotoWorkspace('lectures', '.library-view .show-card')
    await win.waitForTimeout(600)
    await shot('lectures-library')

    try {
      await win.locator('.lectures-page .mode-pill').nth(1).click() // List
      await win.waitForSelector('.lectures-page .folder-list .folder-item', { timeout: 8000 })
      await win.waitForTimeout(600)
      await shot('lectures-list')
      // Select mode: two lectures picked, the Make Video bar live.
      await win.locator('.lectures-page .edit-btn').click()
      await win.locator('.lectures-page .folder-list .folder-item').nth(0).click()
      await win.locator('.lectures-page .folder-list .folder-item').nth(1).click()
      await win.waitForTimeout(500)
      await shot('lectures-make-video')
      await win.locator('.lectures-page .edit-btn').click()
      await win.locator('.lectures-page .mode-pill').nth(0).click() // Library
      await win.waitForSelector('.library-view .show-card', { timeout: 8000 })
      await win.waitForTimeout(400)
    } catch (e) {
      skipped.push(`lectures-list — ${e.message}`)
      console.warn(`  ⚠ skipped lectures-list: ${e.message}`)
      await win.locator('.lectures-page .mode-pill').nth(0).click().catch(() => {})
      await win.waitForTimeout(400)
    }

    await win.locator('.show-card', { hasText: 'Functional Analysis' }).click()
    await win.waitForSelector('.episode-card', { timeout: 8000 })
    await win.waitForTimeout(600)
    await shot('lectures-course')

    // Lecture 9: both streams, the reviewed slides folder and a subtitle file.
    await win.locator('.episode-card', { hasText: 'Lecture 9' }).first().click()
    await win.waitForSelector('.lecture-player', { timeout: 8000 })
    await win.waitForSelector('.lecture-slide-strip .slide-card', { timeout: 8000 })
    await win.waitForTimeout(900)
    await shot('lectures-player')

    try {
      await win.locator('.lecture-player .chapter-trigger--side').click()
      await win.waitForSelector('.transcript-side', { timeout: 6000 })
      await win.waitForTimeout(600)
      await shot('lectures-transcript')
      await win.locator('.lecture-player .chapter-trigger--side').click()
    } catch (e) {
      skipped.push(`lectures-transcript — ${e.message}`)
      console.warn(`  ⚠ skipped lectures-transcript: ${e.message}`)
    }
  })

  // User menu (Help / AutoSlides Project flyout). Capture from Home while still
  // signed in — login below signs out and wipes the demo session.
  // Filling the search input focuses Search (sidebar @focus); bounce back to Home.
  const goHome = async () => {
    await win.evaluate(() => window.__demoNavigate?.('home'))
    await win.waitForSelector('[data-mode="home"]:not(.mode-hidden)', { timeout: 6000 })
    await win.waitForTimeout(400)
  }

  await step('user-menu', async () => {
    await win.locator('.nav-search-input').fill('').catch(() => {})
    await goHome()
    await win.locator('.user-info .user-banner').click()
    await win.waitForSelector('.user-menu-expanded', { timeout: 6000 })
    await win.locator('.user-menu-expanded .account-switcher').hover()
    await win.waitForTimeout(400)
    // CSS box of the banner + dropup + Switch Account flyout, so process-docs
    // can crop the native window shot down to that corner.
    const menuGeom = await win.evaluate(() => {
      const rects = ['.user-info', '.account-flyout']
        .map((sel) => document.querySelector(sel)?.getBoundingClientRect())
        .filter(Boolean)
        .map((r) => ({ x: r.x, y: r.y, r: r.x + r.width, b: r.y + r.height }))
      if (!rects.length) return null
      const pad = 16
      const x = Math.max(0, Math.min(...rects.map((b) => b.x)) - pad)
      const y = Math.max(0, Math.min(...rects.map((b) => b.y)) - pad)
      const right = Math.max(...rects.map((b) => b.r)) + pad
      const bottom = Math.max(...rects.map((b) => b.b)) + pad
      return {
        contentWidth: window.innerWidth,
        contentHeight: window.innerHeight,
        crop: { x, y, width: right - x, height: bottom - y },
      }
    }).catch(() => null)
    if (menuGeom) sectionsManifest['user-menu'] = menuGeom
    await shot('user-menu')
    await win.locator('.user-info .user-banner').click()
    await win.waitForSelector('.user-menu-expanded', { state: 'detached', timeout: 4000 }).catch(() => {})
  })

  // --- signed-out Home, then browser SSO login (real network) -------------
  // Done LAST: signing out wipes the demo session the other views depend on.
  await step('home-signed-out', async () => {
    await win.locator('.user-info .user-banner').click()
    await win.waitForSelector('.user-menu-signout', { timeout: 6000 })
    await win.locator('.user-menu-signout').click()
    await win.waitForSelector('.signin-banner', { timeout: 6000 })
    // mode-hidden is opacity:0 (still "visible" to Playwright) — navigate Home
    // explicitly and wait for the welcome block on the *shown* pane.
    await goHome()
    await win.waitForSelector('[data-mode="home"]:not(.mode-hidden) .home-welcome', { timeout: 8000 })
    await win.evaluate(() => document.querySelector('.hw-demo')?.classList.add('hw-demo--final'))
    await win.waitForTimeout(400)
    await shot('home-signed-out')
  })

  await step('login', async () => {
    // Open the sign-in menu → "Sign in with browser".
    await win.locator('.signin-banner').click()
    await win.waitForSelector('.signin-menu', { timeout: 6000 })
    // `.signin-option` also covers the UserMenuLinks rows — match by text.
    await win.locator('.signin-menu .signin-option', { hasText: /browser|浏览器/i }).click()
    // BrowserLoginView opens a native guest on the live SSO page. Playwright
    // cannot see into it, so wait for the container and give the page time.
    await win.waitForSelector('.browser-login-view', { timeout: 10000 })
    await win.waitForTimeout(9000)
    await shot('login')
  })

  // Record the run's device pixel ratio: native + element captures come out at
  // physical pixels (logical × dpr), so process-docs.mjs downscales by 1/dpr to
  // emit consistent 1× docs images regardless of the capture display's scaling.
  const runDpr = await win.evaluate(() => window.devicePixelRatio).catch(() => 1)

  await app.close()
  // A filtered run only measures the steps it ran, so merge onto whatever a
  // previous full run recorded — overwriting would strip the settings-tab
  // geometry that process-docs.mjs splits the long tabs with.
  const sectionsPath = path.join(outDir, 'sections.json')
  const priorSections = existsSync(sectionsPath)
    ? JSON.parse(readFileSync(sectionsPath, 'utf8'))
    : {}
  writeFileSync(sectionsPath, JSON.stringify({ ...priorSections, ...sectionsManifest }, null, 2))
  console.log(`  ✓ sections.json`)
  writeFileSync(path.join(outDir, 'meta.json'), JSON.stringify({ dpr: runDpr, yuketangGuestHidden }, null, 2))
  console.log(`  ✓ meta.json (dpr ${runDpr})`)
  writeNotes()

  console.log(`\nDone. ${captured.length} screenshot(s) → ${outDir}`)
  if (skipped.length) {
    console.log(`Skipped ${skipped.length}:`)
    for (const s of skipped) console.log(`  - ${s}`)
  }
}

function writeNotes() {
  const list = captured.map((n) => `- \`${n}.png\``).join('\n') || '- (none)'
  const notes = `# Demo-mode screenshots — notes

Generated by \`npm run screenshots\` (launches the app with \`DEMO_MODE=1\`, fabricated
student "Kate" with a made-up Math course list). The English-UI captures here feed the
README via \`npm run docs:images\` (\`scripts/process-docs.mjs\`), which renames/splits
them into \`docs/images/*.png\`. The full refresh flow is:

    npm run screenshots:build   # re-capture (re-package + screenshots)
    npm run docs:images         # process + copy into ../docs/images

The \`## Image processing applied\` section below is appended by \`process-docs.mjs\`.

## Captured this run
${list}

## Mapping: capture → docs/images/ target → README walkthrough
| Capture | docs/images/ target(s) | README section |
|---------|-----------------|----------------|
| login.png | login.png | A. 登录（浏览器 SSO，实时加载真实登录页） |
| home-signed-out.png | home-signed-out.png | A. 未登录 Home（产品演示 + 登录 CTA） |
| onboarding-welcome/output/connection/audio/ai/course-sync/signin/signin-sms/signin-ready/done.png | onboarding-*.png | 首次启动向导（法律声明 + 6 个配置步骤；登录为未登录 / SMS / 已登录三张） |
| onboarding-whats-new.png | onboarding-whats-new.png | What's New 首页（法律声明；按 5.2 升级用户） |
| user-menu-yanhe2.png | user-menu-yanhe2.png | （README 尚未引用）用户菜单 — 延河课堂 2.0 账号 |
| user-menu.png | user-menu.png, user-menu-switcher.png | A. 登录 — 用户菜单 / 切换账号飞出层（后者由 process-docs 从窗口照裁出） |
| home.png | home.png | D. 基础页面（Home / 课程收藏夹） |
| live.png | live.png | D. 直播课程网格 |
| recorded.png | recorded.png | E. 录播课程网格 |
| session.png | session.png | E. 节次列表（加入任务 / 下载） |
| playback.png | playback.png | E. 双流播放 |
| playback-screen.png | playback-screen.png | F. 单流（屏幕录制）+ 幻灯片预览画廊 |
| playback-audio.png | playback-audio.png | （README 尚未引用）音频来源：教室麦克风 |
| tasklist.png | tasklist.png | F. 任务列表（进度 + 后处理） |
| downloads.png | downloads.png | F. 下载队列（下载后自动提取 + 后处理） |
| search.png | search.png | D. 搜索结果 |
| search-yanhe2.png | search-yanhe2.png | （README 尚未引用）搜索 — 延河课堂 2.0 课程 |
| yanhe2-calendar-day.png, yanhe2-calendar-week.png | 同名 | （README 尚未引用）延河课堂 2.0 日历：全部课程 / 我的课程（本周） |
| yanhe2-curriculum.png, yanhe2-sessions.png | 同名 | （README 尚未引用）延河课堂 2.0 课程表：课程网格 / 节次列表 |
| yanhe2-playback.png, yanhe2-transcript.png | 同名 | （README 尚未引用）延河课堂 2.0 播放：服务器幻灯片 / 转写 |
| results-folders.png | results-folders.png | G. 审查幻灯片 — 文件夹（按课程分组） |
| results-grid.png | results-grid.png | G. 图像网格（视图 / 原因筛选 / 徽章 / NO SIGNAL / 编辑模式帧） |
| results-preview.png | results-preview.png | G. 放大预览（编辑模式帧） |
| results-crop.png | results-crop.png | G. 裁剪模式（裁剪框） |
| pdfmaker.png | pdfmaker.png | H. 导出（幻灯片页面选择模式 + PDF / PPTX 导出栏 + 分享幻灯片） |
| clone-slides.png | clone-slides.png | （README 尚未引用）从链接克隆幻灯片 |
| lectures-library.png | lectures-library.png | 讲座库 — 课程海报墙 |
| lectures-list.png | lectures-list.png | 讲座库 — 列表视图（含字幕文件） |
| lectures-make-video.png | lectures-make-video.png | （README 尚未引用）讲座库 — 选择模式 + 制作视频栏 |
| lectures-course.png | lectures-course.png | 讲座库 — 课程详情 / 分集 |
| lectures-player.png | lectures-player.png | 讲座库 — 本地双流播放 + 幻灯片章节条 |
| lectures-transcript.png | lectures-transcript.png | （README 尚未引用）讲座库 — 字幕转写侧栏 |
| watch-notes-obsidian.png, watch-notes-notion.png | 同名 | 随堂笔记：Obsidian / Notion 追加队列（由 __demoSetWatchNotesProvider 换种子） |
| advanced-general.png | settings-general.png + settings-general-basics.png + settings-search-sync.png | B & I. 一般设置（后两张为裁出的「一般」块与「搜索 + 课程同步」块） |
| advanced-image.png | settings-image-output.png + settings-postprocess.png + settings-autocrop.png | I. 图像处理（**拆分为 3 张**） |
| advanced-playback.png | settings-playback.png | I. 下载与播放 |
| advanced-network.png | settings-network.png | I. 网络 |
| advanced-ai.png | settings-ai-service.png + settings-ai-behaviour.png | C & I. AI（**拆分为 2 张**） |
| advanced-ai-ml.png | settings-ai-ml.png | I. AI（ML 模式 / 严格度滑块） |
| advanced-addons-obsidian.png, advanced-addons-notion.png | settings-addons-obsidian.png, settings-addons-notion.png | 设置 > 扩展（Obsidian / Notion 两种服务） |
| tools-webcapture.png | tools-webcapture.png | K. 网页捕获 |
| tools-yuketang.png | tools-yuketang.png | K. 雨课堂 |

## Fully automated — no manual captures

Every \`docs/images/*.png\` is produced by this script + \`process-docs.mjs\`. Two captures that
*look* like they'd need real data but don't:

- **docs/images/login.png** — the script signs out, opens the browser-login view, and lets the
  **live** BIT SSO page load in the embedded webview before capturing. Needs network, but
  it's reproducible (not a hand-taken screenshot).
- **docs/images/extractor-install.png** — \`process-docs.mjs\` crops it from the top "Auto
  Extraction After Download" section of the \`advanced-playback\` capture (the Install
  Extractor button + executable path).

Not in the README walkthrough but worth noting: live slide extraction *running during
playback* (progress/SSIM while a real video plays) still needs a real video — the demo
gallery in \`playback-screen.png\` is seeded with fabricated slides.

## Notes on specific captures

- **Settings tabs** (\`advanced-*.png\`) are **web element screenshots cropped to the
  Settings page's tab-content column** (no window chrome) and **long screenshots**: the
  page body's scroll cap is lifted so the whole tab renders in one image. \`sections.json\`
  records each \`.advanced-setting-section\`'s geometry so \`process-docs.mjs\` can split
  the long tabs at real section boundaries.
- **Defaults**: demo boots from an isolated \`AutoSlides-Demo\` userData dir, so all
  settings show factory **defaults** (the demo never touches your real profile).
- **Slides page** (\`results-*.png\`, \`pdfmaker.png\`) uses **fabricated**
  folders/slides drawn as SVGs — it reads **no real files** (slides, the NO SIGNAL
  not_slide, the PowerPoint-edit frame, and the seeded crop box are all synthetic).
  Functional Analysis week 9 carries two share links, week 10 a part-way upload.
- **Yanhe 2.0** (\`yanhe2-*.png\`, \`search-yanhe2.png\`) comes from
  \`renderer/demo/demoYanhe2.ts\`: the cast's current-semester courses on a fixed
  weekly timetable dated from the capture week, so the Calendar day shot is empty
  on a weekend. Server slides and the transcript are fabricated; nothing is fetched.
- **Dates follow the capture day**: the demo term (\`demoTerm()\`) is the current one.
`
  writeFileSync(path.join(outDir, 'NOTES.md'), notes)
  console.log(`  ✓ NOTES.md`)
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
