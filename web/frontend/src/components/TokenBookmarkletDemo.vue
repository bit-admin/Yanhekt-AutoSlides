<template>
  <div class="bm-demo" aria-hidden="false">
    <button type="button" class="bm-demo-close" :aria-label="$t('webAuth.demoClose')" @click="emit('close')">
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
        <line x1="18" y1="6" x2="6" y2="18" />
        <line x1="6" y1="6" x2="18" y2="18" />
      </svg>
    </button>

    <!-- One looping scene, four acts: drag to bar → sign in on aita.yanhekt.cn
         → sign in on www.yanhekt.cn, click the bookmark, choose OK → both fields
         fill in. Each sign-in is shown the same way (click Sign In, an avatar
         with a check appears) so the two acts read as a pair. -->
    <svg class="bm-demo-art" viewBox="0 0 520 242" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
      <defs>
        <filter id="bmDemoShadow" x="-25%" y="-25%" width="150%" height="170%">
          <feDropShadow dx="0" dy="3" stdDeviation="4" flood-color="#000000" flood-opacity="0.16" />
        </filter>
        <!-- One avatar with a check badge, reused by both sites -->
        <g id="bmDemoAvatar">
          <circle class="d-avatar-face" cx="440" cy="87" r="9" />
          <circle class="d-avatar-glyph" cx="440" cy="84.5" r="3" />
          <path class="d-avatar-glyph" d="M434.5 92.5 a5.5 4.5 0 0 1 11 0 z" />
          <circle class="d-check-badge" cx="447.5" cy="93.5" r="5" />
          <path class="d-check-mark" d="M445.3 93.6 l1.5 1.5 l2.9 -3" />
        </g>
      </defs>

      <!-- Browser scene: bar, the two sites, bookmark, confirm dialog (fades out for act 4) -->
      <g class="d-scene">
        <!-- Acts 2–3 backdrop: address pill, then one page per site -->
        <g class="d-site">
          <rect class="d-address" x="160" y="8" width="200" height="26" rx="13" />
          <path class="d-lock" d="M176.5 19 v-2.5 a3 3 0 0 1 6 0 V19" fill="none" />
          <rect class="d-lock-body" x="174.5" y="19" width="10" height="7.5" rx="1.5" />
          <!-- The address changes from aita to www between acts 2 and 3 -->
          <text class="d-address-text d-address-aita" x="268" y="25.5" text-anchor="middle">aita.yanhekt.cn</text>
          <text class="d-address-text d-address-www" x="268" y="25.5" text-anchor="middle">www.yanhekt.cn</text>
          <!-- Page-load bar under the address while navigating to www -->
          <rect class="d-progress" x="172" y="31" width="176" height="2" rx="1" />

          <!-- aita (Yanhe 2.0): brand, Sign In, side navigation and course cards -->
          <g class="d-page-aita">
            <text class="d-brand" x="72" y="91">{{ $t('webAuth.tokenHintYanhe2') }}</text>
            <g class="d-signin d-signin-aita">
              <rect class="d-signin-face" x="404" y="77" width="56" height="20" rx="10" />
              <text class="d-signin-text" x="432" y="90.5" text-anchor="middle">{{ $t('webAuth.signIn') }}</text>
            </g>
            <use class="d-avatar d-avatar-aita" href="#bmDemoAvatar" />
            <rect class="d-thumb" x="70" y="104" width="58" height="52" rx="8" />
            <rect class="d-line d-line--head" x="79" y="113" width="40" height="6" rx="3" />
            <rect class="d-line" x="79" y="125" width="34" height="6" rx="3" />
            <rect class="d-line" x="79" y="137" width="38" height="6" rx="3" />
            <rect class="d-thumb" x="142" y="104" width="96" height="52" rx="8" />
            <rect class="d-line" x="151" y="111" width="78" height="20" rx="4" />
            <rect class="d-line" x="151" y="140" width="48" height="6" rx="3" />
            <rect class="d-thumb" x="246" y="104" width="96" height="52" rx="8" />
            <rect class="d-line" x="255" y="111" width="78" height="20" rx="4" />
            <rect class="d-line" x="255" y="140" width="56" height="6" rx="3" />
            <rect class="d-thumb" x="350" y="104" width="96" height="52" rx="8" />
            <rect class="d-line" x="359" y="111" width="78" height="20" rx="4" />
            <rect class="d-line" x="359" y="140" width="42" height="6" rx="3" />
          </g>

          <!-- www (Yanhekt): brand, Sign In, a lecture video with its details -->
          <g class="d-page-www">
            <text class="d-brand" x="72" y="91">{{ $t('webAuth.tokenHintYanhekt') }}</text>
            <g class="d-signin d-signin-www">
              <rect class="d-signin-face" x="404" y="77" width="56" height="20" rx="10" />
              <text class="d-signin-text" x="432" y="90.5" text-anchor="middle">{{ $t('webAuth.signIn') }}</text>
            </g>
            <use class="d-avatar d-avatar-www" href="#bmDemoAvatar" />
            <rect class="d-thumb" x="70" y="104" width="112" height="56" rx="8" />
            <polygon class="d-play" points="119,122 136,132 119,142" />
            <rect class="d-line d-line--head" x="198" y="106" width="200" height="11" rx="5.5" />
            <rect class="d-line" x="198" y="126" width="150" height="8" rx="4" />
            <rect class="d-line" x="198" y="142" width="180" height="8" rx="4" />
          </g>
        </g>

        <!-- Bookmarks bar with the dashed drop slot -->
        <rect class="d-bar" x="40" y="44" width="440" height="24" rx="8" />
        <rect class="d-mark" x="56" y="52" width="34" height="8" rx="4" />
        <rect class="d-mark" x="98" y="52" width="26" height="8" rx="4" />
        <rect class="d-mark" x="132" y="52" width="26" height="8" rx="4" />
        <rect class="d-slot" x="250" y="49" width="120" height="14" rx="4" />

        <!-- The bookmark that appears in the bar after the drop; dimmed on aita,
             where it is not used yet -->
        <g class="d-bookmark">
          <path class="d-bookmark-glyph" d="M258 52.5 a1.5 1.5 0 0 1 1.5 -1.5 h4.5 a1.5 1.5 0 0 1 1.5 1.5 v9.5 l-3.75 -2.9 -3.75 2.9 z" />
          <text class="d-bookmark-text" x="318" y="60" text-anchor="middle">{{ $t('webAuth.bookmarkletLabel') }}</text>
        </g>

        <!-- The bookmarklet's confirm: says what it found, OK returns here -->
        <g class="d-modal">
          <g filter="url(#bmDemoShadow)">
            <rect class="d-modal-face" x="116" y="78" width="288" height="76" rx="10" />
          </g>
          <text class="d-modal-source" x="132" y="94">www.yanhekt.cn</text>
          <text class="d-modal-line" x="132" y="109">{{ $t('webAuth.demoModalLine1') }}</text>
          <text class="d-modal-line" x="132" y="122">{{ $t('webAuth.demoModalLine2') }}</text>
          <rect class="d-modal-btn d-modal-btn--cancel" x="292" y="129" width="50" height="17" rx="8.5" />
          <text class="d-modal-btn-text d-modal-btn-text--cancel" x="317" y="140.5" text-anchor="middle">{{ $t('webAuth.demoModalCancel') }}</text>
          <rect class="d-modal-btn d-modal-btn--ok" x="348" y="129" width="44" height="17" rx="8.5" />
          <text class="d-modal-btn-text d-modal-btn-text--ok" x="370" y="140.5" text-anchor="middle">{{ $t('webAuth.demoModalOk') }}</text>
        </g>
      </g>

      <!-- Act 4: back in AutoSlides, the paste step fills itself in, one labelled field per platform -->
      <g class="d-paste">
        <text class="d-input-label" x="112" y="50">{{ $t('webAuth.tokenHintYanhekt') }}</text>
        <rect class="d-input" x="110" y="55" width="300" height="30" rx="8" />
        <text class="d-input-text d-fill-text d-fill-text--1" x="126" y="75">c9f2a41e8b73d05f6aa1</text>
        <text class="d-input-label" x="112" y="103">{{ $t('webAuth.tokenHintYanhe2') }}</text>
        <rect class="d-input" x="110" y="108" width="300" height="30" rx="8" />
        <text class="d-input-text d-fill-text d-fill-text--2" x="126" y="128">eyJhbGciOiJIUzI1NiJ9…</text>
        <text class="d-paste-back" x="310" y="166" text-anchor="middle">{{ $t('webAuth.back') }}</text>
        <rect class="d-paste-verify" x="336" y="147" width="74" height="28" rx="14" />
        <text class="d-paste-verify-text" x="373" y="165" text-anchor="middle">{{ $t('webAuth.tokenConfirm') }}</text>
      </g>

      <!-- Click feedback rings, one per click -->
      <circle class="d-ring d-ring-aita" cx="432" cy="87" r="22" />
      <circle class="d-ring d-ring-www" cx="432" cy="87" r="22" />
      <circle class="d-ring d-ring-bookmark" cx="310" cy="56" r="22" />
      <circle class="d-ring d-ring-ok" cx="370" cy="137.5" r="22" />
      <circle class="d-ring d-ring-verify" cx="373" cy="161" r="22" />

      <!-- The draggable button, drawn at its resting spot; keyframes carry it into the slot -->
      <g class="d-btn">
        <g filter="url(#bmDemoShadow)">
          <rect class="d-btn-face" x="175" y="150" width="170" height="34" rx="10" />
        </g>
        <path class="d-btn-glyph" d="M192 160 a2.5 2.5 0 0 1 2.5 -2.5 h7 a2.5 2.5 0 0 1 2.5 2.5 v15 l-6 -4.6 -6 4.6 z" />
        <text class="d-btn-label" x="272" y="171.5" text-anchor="middle">{{ $t('webAuth.bookmarkletLabel') }}</text>
      </g>

      <!-- Cursor (drawn with its tip at the origin, moved via keyframes) -->
      <g class="d-cursor">
        <path class="d-cursor-shape" d="M0 0 l 0 26 l 6.5 -6.5 l 4.5 10 l 5 -2 l -4.5 -10 l 9 -0.5 z" />
      </g>

      <!-- Step dots: which of the four acts is playing -->
      <g class="d-dots">
        <rect class="d-dot" x="239" y="201" width="6" height="6" rx="3" />
        <rect class="d-dot" x="251" y="201" width="6" height="6" rx="3" />
        <rect class="d-dot" x="263" y="201" width="6" height="6" rx="3" />
        <rect class="d-dot" x="275" y="201" width="6" height="6" rx="3" />
        <rect class="d-dot-on d-dot-on-1" x="239" y="201" width="6" height="6" rx="3" />
        <rect class="d-dot-on d-dot-on-2" x="251" y="201" width="6" height="6" rx="3" />
        <rect class="d-dot-on d-dot-on-3" x="263" y="201" width="6" height="6" rx="3" />
        <rect class="d-dot-on d-dot-on-4" x="275" y="201" width="6" height="6" rx="3" />
      </g>

      <!-- Captions: one per act, act 3 has two (sign in and click, then OK) -->
      <text class="d-cap d-cap-1" x="260" y="232" text-anchor="middle">{{ $t('webAuth.demoStep1') }}</text>
      <text class="d-cap d-cap-2" x="260" y="232" text-anchor="middle">{{ $t('webAuth.demoStep2') }}</text>
      <text class="d-cap d-cap-3" x="260" y="232" text-anchor="middle">{{ $t('webAuth.demoStep3') }}</text>
      <text class="d-cap d-cap-3b" x="260" y="232" text-anchor="middle">{{ $t('webAuth.demoStepConfirm') }}</text>
      <text class="d-cap d-cap-4" x="260" y="232" text-anchor="middle">{{ $t('webAuth.demoStep4') }}</text>
    </svg>
  </div>
</template>

<script setup lang="ts">
const emit = defineEmits<{ close: [] }>()
</script>

<style scoped>
/* Floats on the page background — no panel of its own. The wrapper ignores the
   pointer so it never intercepts drags aimed at the real bookmarklet button. */
.bm-demo {
  position: relative;
  pointer-events: none;
  --demo-dur: 27s;
}

.bm-demo-close {
  position: absolute;
  top: -0.25rem;
  right: -0.25rem;
  display: flex;
  align-items: center;
  justify-content: center;
  width: 1.75rem;
  height: 1.75rem;
  border: none;
  border-radius: 50%;
  background: transparent;
  color: var(--text-secondary);
  cursor: pointer;
  pointer-events: auto;
  transition: background-color 0.15s;
  z-index: var(--z-base);
}

.bm-demo-close:hover {
  background-color: var(--bg-hover);
}

.bm-demo-art {
  display: block;
  width: 100%;
  height: auto;
  overflow: visible;
}

/* ===== Static scene pieces ===== */
.d-bar {
  fill: var(--bg-hover);
}

.d-mark {
  fill: var(--border-strong);
}

.d-address {
  fill: var(--bg-hover);
  stroke: var(--border-color);
  stroke-width: 1;
}

.d-lock {
  stroke: var(--text-muted);
  stroke-width: 1.5;
  stroke-linecap: round;
}

.d-lock-body {
  fill: var(--text-muted);
}

.d-address-text {
  fill: var(--text-secondary);
  font-family: inherit;
  font-size: 12.5px;
  font-weight: 500;
}

.d-brand {
  fill: var(--text-primary);
  font-family: inherit;
  font-size: 12px;
  font-weight: 700;
}

.d-signin-face {
  fill: transparent;
  stroke: var(--text-secondary);
  stroke-width: 1.25;
}

.d-signin-text {
  fill: var(--text-primary);
  font-family: inherit;
  font-size: 9.5px;
  font-weight: 600;
}

.d-avatar-face {
  fill: var(--border-strong);
}

.d-avatar-glyph {
  fill: var(--bg-page);
}

.d-check-badge {
  fill: var(--success);
  stroke: var(--bg-page);
  stroke-width: 1.5;
}

.d-check-mark {
  fill: none;
  stroke: var(--bg-page);
  stroke-width: 1.5;
  stroke-linecap: round;
  stroke-linejoin: round;
}

.d-thumb {
  fill: var(--bg-hover);
  stroke: var(--border-color);
  stroke-width: 1;
}

.d-play {
  fill: var(--border-strong);
}

.d-line {
  fill: var(--border-strong);
  opacity: 0.45;
}

.d-line--head {
  opacity: 0.8;
}

.d-bookmark-glyph {
  fill: var(--accent-deep);
}

.d-bookmark-text {
  fill: var(--accent-deep);
  font-family: inherit;
  font-size: 9.5px;
  font-weight: 600;
}

.d-modal-face {
  fill: var(--bg-surface);
  stroke: var(--border-color);
  stroke-width: 1;
}

html[data-theme='dark'] .d-modal-face {
  fill: var(--bg-elevated);
}

.d-modal-source {
  fill: var(--text-muted);
  font-family: inherit;
  font-size: 9px;
}

.d-modal-line {
  fill: var(--text-primary);
  font-family: inherit;
  font-size: 10.5px;
}

.d-modal-btn--cancel {
  fill: var(--bg-hover);
}

.d-modal-btn--ok {
  fill: var(--accent-deep);
}

.d-modal-btn-text--cancel {
  fill: var(--text-primary);
  font-family: inherit;
  font-size: 9.5px;
  font-weight: 600;
}

.d-modal-btn-text--ok {
  fill: #ffffff;
  font-family: inherit;
  font-size: 9.5px;
  font-weight: 600;
}

.d-input-label {
  fill: var(--text-secondary);
  font-family: inherit;
  font-size: 10.5px;
  font-weight: 600;
}

.d-input {
  fill: var(--bg-surface);
  stroke: var(--border-input);
  stroke-width: 1.5;
}

html[data-theme='dark'] .d-input {
  fill: transparent;
}

.d-input-text {
  fill: var(--text-primary);
  font-family: inherit;
  font-size: 12px;
  letter-spacing: 1px;
}

.d-paste-back {
  fill: var(--accent-deep);
  font-family: inherit;
  font-size: 12px;
  font-weight: 600;
}

.d-paste-verify {
  fill: var(--accent-deep);
}

.d-paste-verify-text {
  fill: #ffffff;
  font-family: inherit;
  font-size: 12px;
  font-weight: 600;
}

.d-btn-face {
  fill: var(--accent-deep);
}

.d-btn-glyph {
  fill: #ffffff;
}

.d-btn-label {
  fill: #ffffff;
  font-family: inherit;
  font-size: 13px;
  font-weight: 700;
}

.d-ring {
  fill: none;
  stroke: var(--accent-deep);
  stroke-width: 2.5;
}

.d-cursor-shape {
  fill: var(--text-primary);
  stroke: var(--bg-page);
  stroke-width: 1.75;
  stroke-linejoin: round;
}

.d-dot {
  fill: var(--border-strong);
}

.d-dot-on {
  fill: var(--text-primary);
}

.d-cap {
  fill: var(--text-secondary);
  font-family: inherit;
  font-size: 14px;
  font-weight: 500;
}

/* ===== Timeline =====
   One 27s loop (1% = 0.27s), all keyframe percentages synchronized:
   Act 1   0–20%  cursor grabs the button, drags it into the slot   (caption 1)
   Act 2  21–46%  aita page in; bookmark dims; click Sign In, avatar (caption 2)
   Act 3  46–76%  load bar, www page in; click Sign In, avatar      (caption 3)
                  bookmark lights up; click it; dialog; click OK    (caption 3b)
   Act 4  77–95%  paste step: both labelled fields fill, Verify     (caption 4)
                  fades out completely by 95% before the scene and
          95–100% the drag button return for the next loop
   Clicks: aita Sign In 33.8, www Sign In 55.3, bookmark 63.8, OK 71.8, Verify 89. */

.d-scene {
  animation: d-scene var(--demo-dur) ease-in-out infinite;
}

@keyframes d-scene {
  0%, 73.5% { opacity: 1; }
  77%, 95% { opacity: 0; }
  99%, 100% { opacity: 1; }
}

.d-slot {
  fill: none;
  stroke: var(--accent-deep);
  stroke-width: 1.5;
  stroke-dasharray: 3 3;
  animation: d-slot var(--demo-dur) ease-in-out infinite;
}

@keyframes d-slot {
  0%, 10% { opacity: 1; stroke-width: 1.5; }
  12% { stroke-width: 2.4; }
  18% { opacity: 1; stroke-width: 2.4; }
  21%, 95% { opacity: 0; stroke-width: 1.5; }
  99%, 100% { opacity: 1; stroke-width: 1.5; }
}

.d-btn {
  opacity: 1;
  transform-box: view-box;
  transform-origin: 260px 167px;
  animation: d-btn var(--demo-dur) ease-in-out infinite;
}

@keyframes d-btn {
  0%, 10% { transform: translate(0, 0) scale(1); opacity: 1; }
  18% { transform: translate(50px, -107px) scale(0.62); opacity: 1; }
  20% { transform: translate(50px, -107px) scale(0.5); opacity: 0; }
  92%, 95% { transform: translate(0, 0) scale(1); opacity: 0; }
  99%, 100% { transform: translate(0, 0) scale(1); opacity: 1; }
}

/* Pops in on the drop, dims while on aita (not used there), lights up again
   on www just before it is clicked. */
.d-bookmark {
  opacity: 0;
  transform-box: view-box;
  transform-origin: 310px 56px;
  animation: d-bookmark var(--demo-dur) ease-in-out infinite;
}

@keyframes d-bookmark {
  0%, 18% { opacity: 0; transform: scale(0.6); }
  21% { opacity: 1; transform: scale(1.12); }
  23% { opacity: 1; transform: scale(1); }
  27% { opacity: 0.3; transform: scale(1); }
  58% { opacity: 0.3; transform: scale(1); }
  60.5% { opacity: 1; transform: scale(1.1); }
  62.5% { opacity: 1; transform: scale(1); }
  92% { opacity: 1; transform: scale(1); }
  95%, 100% { opacity: 0; transform: scale(0.6); }
}

.d-site {
  opacity: 0;
  animation: d-site var(--demo-dur) ease-in-out infinite;
}

@keyframes d-site {
  0%, 21% { opacity: 0; transform: translateY(6px); }
  25% { opacity: 1; transform: translateY(0); }
  76% { opacity: 1; transform: translateY(0); }
  80%, 100% { opacity: 0; transform: translateY(6px); }
}

/* Navigating from aita to www (46–52.5%): the load bar runs, the address
   crossfades, and the aita page slides out left as the www page slides in. */
.d-progress {
  fill: var(--accent-deep);
  opacity: 0;
  transform-box: fill-box;
  transform-origin: left center;
  animation: d-progress var(--demo-dur) ease-in-out infinite;
}

@keyframes d-progress {
  0%, 46% { opacity: 0; transform: scaleX(0); }
  47% { opacity: 1; transform: scaleX(0.1); }
  50% { opacity: 1; transform: scaleX(1); }
  52%, 100% { opacity: 0; transform: scaleX(1); }
}

.d-address-aita {
  animation: d-address-aita var(--demo-dur) ease-in-out infinite;
}

@keyframes d-address-aita {
  0%, 47% { opacity: 1; }
  49.5%, 92% { opacity: 0; }
  94%, 100% { opacity: 1; }
}

.d-address-www {
  opacity: 0;
  animation: d-address-www var(--demo-dur) ease-in-out infinite;
}

@keyframes d-address-www {
  0%, 47% { opacity: 0; }
  49.5%, 92% { opacity: 1; }
  94%, 100% { opacity: 0; }
}

.d-page-aita {
  animation: d-page-aita var(--demo-dur) ease-in-out infinite;
}

@keyframes d-page-aita {
  0%, 47.5% { opacity: 1; transform: translateX(0); }
  50.5%, 92% { opacity: 0; transform: translateX(-18px); }
  94%, 100% { opacity: 1; transform: translateX(0); }
}

.d-page-www {
  opacity: 0;
  animation: d-page-www var(--demo-dur) ease-in-out infinite;
}

@keyframes d-page-www {
  0%, 49% { opacity: 0; transform: translateX(18px); }
  52.5% { opacity: 1; transform: translateX(0); }
  92% { opacity: 1; transform: translateX(0); }
  94%, 100% { opacity: 0; transform: translateX(18px); }
}

/* Sign In → avatar with a check, on aita (click 33.8) then on www (click 55.3) */
.d-avatar {
  opacity: 0;
  transform-box: fill-box;
  transform-origin: center;
}

.d-signin-aita {
  animation: d-signin-aita var(--demo-dur) ease-in-out infinite;
}

@keyframes d-signin-aita {
  0%, 34.6% { opacity: 1; }
  36.5%, 92% { opacity: 0; }
  94%, 100% { opacity: 1; }
}

.d-avatar-aita {
  animation: d-avatar-aita var(--demo-dur) ease-out infinite;
}

@keyframes d-avatar-aita {
  0%, 35.5% { opacity: 0; transform: scale(0.5); }
  37.5% { opacity: 1; transform: scale(1.15); }
  39% { opacity: 1; transform: scale(1); }
  92% { opacity: 1; transform: scale(1); }
  94%, 100% { opacity: 0; transform: scale(0.5); }
}

.d-signin-www {
  animation: d-signin-www var(--demo-dur) ease-in-out infinite;
}

@keyframes d-signin-www {
  0%, 56.1% { opacity: 1; }
  58%, 92% { opacity: 0; }
  94%, 100% { opacity: 1; }
}

.d-avatar-www {
  animation: d-avatar-www var(--demo-dur) ease-out infinite;
}

@keyframes d-avatar-www {
  0%, 57% { opacity: 0; transform: scale(0.5); }
  59% { opacity: 1; transform: scale(1.15); }
  60.5% { opacity: 1; transform: scale(1); }
  92% { opacity: 1; transform: scale(1); }
  94%, 100% { opacity: 0; transform: scale(0.5); }
}

.d-modal {
  opacity: 0;
  transform-box: view-box;
  transform-origin: 260px 116px;
  animation: d-modal var(--demo-dur) ease-in-out infinite;
}

@keyframes d-modal {
  0%, 64.6% { opacity: 0; transform: scale(0.94); }
  66.6% { opacity: 1; transform: scale(1); }
  72.6% { opacity: 1; transform: scale(1); }
  74.6%, 100% { opacity: 0; transform: scale(0.97); }
}

.d-paste {
  opacity: 0;
  animation: d-paste var(--demo-dur) ease-in-out infinite;
}

@keyframes d-paste {
  0%, 76% { opacity: 0; transform: translateY(8px); }
  80% { opacity: 1; transform: translateY(0); }
  92% { opacity: 1; transform: translateY(0); }
  95%, 100% { opacity: 0; transform: translateY(8px); }
}

/* Token characters sweep in left-to-right, like an auto-fill, one field after the other */
.d-fill-text--1 {
  animation: d-fill-text-1 var(--demo-dur) ease-out infinite;
}

@keyframes d-fill-text-1 {
  0%, 80% { clip-path: inset(0 100% 0 0); }
  84%, 100% { clip-path: inset(0 -5% 0 0); }
}

.d-fill-text--2 {
  animation: d-fill-text-2 var(--demo-dur) ease-out infinite;
}

@keyframes d-fill-text-2 {
  0%, 83% { clip-path: inset(0 100% 0 0); }
  87%, 100% { clip-path: inset(0 -5% 0 0); }
}

/* Rings: each pulses once at its own click */
.d-ring {
  opacity: 0;
  transform-box: fill-box;
  transform-origin: center;
}

.d-ring-aita {
  animation: d-ring-aita var(--demo-dur) ease-out infinite;
}

@keyframes d-ring-aita {
  0%, 33.8% { opacity: 0; transform: scale(0.15); }
  34.6% { opacity: 0.85; transform: scale(0.4); }
  37%, 100% { opacity: 0; transform: scale(1.1); }
}

.d-ring-www {
  animation: d-ring-www var(--demo-dur) ease-out infinite;
}

@keyframes d-ring-www {
  0%, 55.3% { opacity: 0; transform: scale(0.15); }
  56.1% { opacity: 0.85; transform: scale(0.4); }
  58.5%, 100% { opacity: 0; transform: scale(1.1); }
}

.d-ring-bookmark {
  animation: d-ring-bookmark var(--demo-dur) ease-out infinite;
}

@keyframes d-ring-bookmark {
  0%, 63.8% { opacity: 0; transform: scale(0.15); }
  64.6% { opacity: 0.85; transform: scale(0.4); }
  67%, 100% { opacity: 0; transform: scale(1.1); }
}

.d-ring-ok {
  animation: d-ring-ok var(--demo-dur) ease-out infinite;
}

@keyframes d-ring-ok {
  0%, 71.8% { opacity: 0; transform: scale(0.12); }
  72.6% { opacity: 0.7; transform: scale(0.3); }
  74.6%, 100% { opacity: 0; transform: scale(0.65); }
}

.d-ring-verify {
  animation: d-ring-verify var(--demo-dur) ease-out infinite;
}

@keyframes d-ring-verify {
  0%, 89% { opacity: 0; transform: scale(0.12); }
  89.8% { opacity: 0.7; transform: scale(0.3); }
  92.3%, 100% { opacity: 0; transform: scale(0.7); }
}

.d-cursor {
  opacity: 0;
  animation: d-cursor var(--demo-dur) ease-in-out infinite;
}

@keyframes d-cursor {
  0% { transform: translate(430px, 190px) scale(1); opacity: 0; }
  3% { opacity: 1; }
  8%, 10% { transform: translate(266px, 168px) scale(1); }
  18%, 20% { transform: translate(318px, 58px) scale(1); }
  31%, 33% { transform: translate(428px, 88px) scale(1); }
  33.8% { transform: translate(428px, 88px) scale(0.85); }
  34.6% { transform: translate(428px, 88px) scale(1); }
  40%, 47% { transform: translate(470px, 150px) scale(1); }
  53%, 54.5% { transform: translate(428px, 88px) scale(1); }
  55.3% { transform: translate(428px, 88px) scale(0.85); }
  56.1% { transform: translate(428px, 88px) scale(1); }
  59% { transform: translate(428px, 88px) scale(1); }
  62%, 63% { transform: translate(316px, 60px) scale(1); }
  63.8% { transform: translate(316px, 60px) scale(0.85); }
  64.6%, 68% { transform: translate(316px, 60px) scale(1); }
  71%, 71.2% { transform: translate(366px, 136px) scale(1); }
  71.8% { transform: translate(366px, 136px) scale(0.85); }
  72.6% { transform: translate(366px, 136px) scale(1); }
  76%, 85% { transform: translate(450px, 180px) scale(1); }
  88%, 88.3% { transform: translate(370px, 160px) scale(1); }
  89% { transform: translate(370px, 160px) scale(0.85); }
  89.8% { transform: translate(370px, 160px) scale(1); }
  92% { transform: translate(430px, 190px) scale(1); opacity: 1; }
  95%, 100% { transform: translate(430px, 190px) scale(1); opacity: 0; }
}

.d-dot-on {
  opacity: 0;
}

.d-dot-on-1 {
  animation: d-dot-on-1 var(--demo-dur) ease-in-out infinite;
}

@keyframes d-dot-on-1 {
  0%, 19.5% { opacity: 1; }
  21%, 96% { opacity: 0; }
  98%, 100% { opacity: 1; }
}

.d-dot-on-2 {
  animation: d-dot-on-2 var(--demo-dur) ease-in-out infinite;
}

@keyframes d-dot-on-2 {
  0%, 20.5% { opacity: 0; }
  22%, 45.5% { opacity: 1; }
  47%, 100% { opacity: 0; }
}

.d-dot-on-3 {
  animation: d-dot-on-3 var(--demo-dur) ease-in-out infinite;
}

@keyframes d-dot-on-3 {
  0%, 46.5% { opacity: 0; }
  48%, 75.5% { opacity: 1; }
  77%, 100% { opacity: 0; }
}

.d-dot-on-4 {
  animation: d-dot-on-4 var(--demo-dur) ease-in-out infinite;
}

@keyframes d-dot-on-4 {
  0%, 76.5% { opacity: 0; }
  78%, 92.5% { opacity: 1; }
  94%, 100% { opacity: 0; }
}

.d-cap {
  opacity: 0;
}

.d-cap-1 {
  animation: d-cap-1 var(--demo-dur) ease-in-out infinite;
}

@keyframes d-cap-1 {
  0%, 19% { opacity: 1; }
  21%, 96% { opacity: 0; }
  98%, 100% { opacity: 1; }
}

.d-cap-2 {
  animation: d-cap-2 var(--demo-dur) ease-in-out infinite;
}

@keyframes d-cap-2 {
  0%, 21% { opacity: 0; }
  23.5%, 45% { opacity: 1; }
  47%, 100% { opacity: 0; }
}

.d-cap-3 {
  animation: d-cap-3 var(--demo-dur) ease-in-out infinite;
}

@keyframes d-cap-3 {
  0%, 47% { opacity: 0; }
  49.5%, 64.6% { opacity: 1; }
  66.6%, 100% { opacity: 0; }
}

.d-cap-3b {
  animation: d-cap-3b var(--demo-dur) ease-in-out infinite;
}

@keyframes d-cap-3b {
  0%, 65.6% { opacity: 0; }
  67.6%, 75% { opacity: 1; }
  77%, 100% { opacity: 0; }
}

.d-cap-4 {
  animation: d-cap-4 var(--demo-dur) ease-in-out infinite;
}

@keyframes d-cap-4 {
  0%, 77% { opacity: 0; }
  79.5%, 92% { opacity: 1; }
  94%, 100% { opacity: 0; }
}

/* Reduced motion: freeze on a composed "how it ends up" scene */
@media (prefers-reduced-motion: reduce) {
  .d-scene,
  .d-slot,
  .d-btn,
  .d-bookmark,
  .d-site,
  .d-progress,
  .d-address-aita,
  .d-address-www,
  .d-page-aita,
  .d-page-www,
  .d-signin-aita,
  .d-signin-www,
  .d-avatar-aita,
  .d-avatar-www,
  .d-modal,
  .d-paste,
  .d-fill-text--1,
  .d-fill-text--2,
  .d-ring,
  .d-cursor,
  .d-dot-on,
  .d-cap {
    animation: none;
  }

  .d-site,
  .d-address-www,
  .d-page-www,
  .d-avatar-www,
  .d-bookmark,
  .d-cap-3 {
    opacity: 1;
    transform: none;
  }

  .d-address-aita,
  .d-page-aita,
  .d-signin-www,
  .d-progress,
  .d-slot,
  .d-modal,
  .d-paste,
  .d-ring,
  .d-cursor,
  .d-dots {
    opacity: 0;
  }
}
</style>
