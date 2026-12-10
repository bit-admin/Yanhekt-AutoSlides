<template>
  <!--
    Emby-inspired immersive local player.
    Reuses dual-controls tokens from playerControlBar.css; layout is cinema-style
    (floating top bar + bottom overlay) rather than a separate app toolbar.
  -->
  <div
    v-release-pointer-focus
    class="lecture-player"
    tabindex="0"
    ref="rootEl"
    :class="{ 'controls-hidden': !controlsVisible && isPlaying }"
    :style="transcriptWidth === null ? undefined : { '--transcript-width': `${transcriptWidth}px` }"
    @keydown="onKeydown"
    @mousemove="showControls"
    @mouseleave="onPointerLeave"
  >
    <div class="player-main">
    <!-- Floating top bar -->
    <div
      class="top-bar"
      :class="{ 'controls-hidden': !controlsVisible && isPlaying, 'beside-transcript': showTranscript }"
      @mouseenter="pointerOverControls = true"
      @mouseleave="pointerOverControls = false"
    >
      <button type="button" class="top-back" @click="emit('back')" :title="$t('lectures.libraryBack')">
        <svg width="18" height="18" viewBox="0 0 16 16" aria-hidden="true">
          <path d="M10 3L5 8l5 5" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/>
        </svg>
      </button>

      <div class="top-titles" :title="headerTitle">
        <div class="top-episode">{{ episodeLine }}</div>
        <div class="top-course">{{ course.title }}</div>
      </div>

      <div class="top-right">
        <div class="single-volume top-volume">
          <button
            class="dual-icon-button"
            type="button"
            @click="toggleMute"
            :title="isMuted || effectiveVolume <= 0 ? $t('playback.unmute') : $t('playback.mute')"
          >
            <svg v-if="!(isMuted || effectiveVolume <= 0)" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true">
              <polygon points="11,5 6,9 2,9 2,15 6,15 11,19"/>
              <path d="M15.54 8.46a5 5 0 0 1 0 7.07"/>
              <path d="M19.07 4.93a10 10 0 0 1 0 14.14"/>
            </svg>
            <svg v-else width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true">
              <polygon points="11,5 6,9 2,9 2,15 6,15 11,19"/>
              <line x1="23" y1="9" x2="17" y2="15"/>
              <line x1="17" y1="9" x2="23" y2="15"/>
            </svg>
          </button>
          <input
            class="dual-seek single-volume-slider"
            type="range"
            min="0"
            max="1"
            step="0.05"
            :value="effectiveVolume"
            :style="{ '--dual-progress': volumeProgress }"
            :aria-label="$t('playback.volume')"
            @input="onVolumeInput"
          />
        </div>
      </div>
    </div>

    <div v-if="errorMessage" class="player-error" :class="{ 'beside-transcript': showTranscript }">
      <span class="selectable">{{ errorMessage }}</span>
      <div class="player-error-actions">
        <template v-for="(path, i) in failedPaths" :key="path">
          <button
            type="button"
            :class="['btn', 'btn--sm', { 'btn--primary': i === 0 }]"
            :title="path"
            @click="openExternally(path)"
          >
            {{ $t('lectures.openExternally') }}<template v-if="failedPaths.length > 1">: {{ fileNameOf(path) }}</template>
          </button>
          <button type="button" class="btn btn--sm" :title="path" @click="reveal(path)">
            {{ $t('lectures.revealInFolder') }}<template v-if="failedPaths.length > 1">: {{ fileNameOf(path) }}</template>
          </button>
        </template>
      </div>
    </div>

    <!-- Stage -->
    <div ref="stageEl" class="stage">
      <div class="stage-main">
      <!-- Dual -->
      <div v-if="isDualMode" class="dual-video-grid">
        <div class="dual-video-panel" :style="{ order: cameraOrder }">
          <div class="dual-video-label">{{ cameraPaneLabel }}</div>
          <video
            :ref="setCameraRef"
            class="dual-video-player"
            preload="metadata"
            playsinline
            :poster="overrides.playbackDemo?.poster('camera')"
            @timeupdate="onTimeUpdate"
            @play="onPlayStateChanged"
            @pause="onPlayStateChanged"
            @ended="onPlayStateChanged"
            @click="togglePlay"
          />
        </div>
        <div class="dual-video-panel" :style="{ order: screenOrder }">
          <div class="dual-video-label">{{ screenPaneLabel }}</div>
          <video
            :ref="setScreenRef"
            class="dual-video-player"
            preload="metadata"
            playsinline
            :poster="overrides.playbackDemo?.poster('screen')"
            @timeupdate="onTimeUpdate"
            @play="onPlayStateChanged"
            @pause="onPlayStateChanged"
            @ended="onPlayStateChanged"
            @click="togglePlay"
          />
        </div>
      </div>

      <!-- Single -->
      <div v-else class="single-stage">
        <video
          :ref="setSingleRef"
          class="dual-video-player single-video-player"
          preload="metadata"
          playsinline
          :poster="overrides.playbackDemo?.poster(streamMode === 'camera' ? 'camera' : 'screen')"
          @timeupdate="onTimeUpdate"
          @play="onPlayStateChanged"
          @pause="onPlayStateChanged"
          @ended="onPlayStateChanged"
          @click="togglePlay"
        />
      </div>

      <!--
        Classroom mic track. Outside the dual/single stages so switching modes
        does not remount it and lose the play position.
      -->
      <audio v-if="hasMicAudio" :ref="setMicRef" preload="auto" class="mic-audio-track"></audio>

      <!-- Same ring as the playback page, for the initial attach and any stall. -->
      <BufferingOverlay v-if="isLoading || isBuffering" />

      <!-- Captions sit just above the controls, and drop down when those hide. -->
      <div v-if="caption" class="caption-layer" :style="{ bottom: `${captionBottom}px` }">
        <span class="caption-text">{{ caption }}</span>
      </div>

      <!-- Bottom overlay controls -->
      <div
        ref="bottomOverlayEl"
        class="bottom-overlay"
        :class="{ 'controls-hidden': !controlsVisible && isPlaying }"
        @mouseenter="pointerOverControls = true"
        @mouseleave="pointerOverControls = false"
        @focusin="onControlsFocusIn"
        @focusout="onControlsFocusOut"
      >
        <div class="meta-row">
          <div class="meta-left">
            <div class="meta-episode">{{ episodeLine }}</div>
            <div class="meta-course">{{ course.title }}</div>
          </div>
          <div class="meta-time">
            {{ formatTime(currentTime) }}
            <span class="meta-time-sep">/</span>
            {{ canSeek ? formatTime(duration) : '—' }}
          </div>
        </div>

        <LectureSlideStrip
          v-if="hasChapters && slidesStripOpen"
          :chapters="chapters"
          :active-chapter-id="activeChapterId"
          :thumbnail-map="thumbnailMap"
          @load-thumbnail="loadThumbnail"
          @seek="seek"
        />

        <input
          class="dual-seek seek-bar"
          type="range"
          min="0"
          :max="duration || 0"
          step="0.1"
          :value="currentTime"
          :style="{ '--dual-progress': seekProgress }"
          :disabled="!canSeek"
          :aria-label="$t('playback.seek')"
          :aria-valuenow="currentTime"
          @input="onSeekInput"
        />

        <div class="transport-row">
          <div class="transport-left">
            <button
              class="dual-icon-button skip-btn"
              type="button"
              @click="seek(currentTime - 10)"
              title="-10s"
            >
              <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                <path d="M11 18V6l-8.5 6L11 18zm.5-6l8.5 6V6l-8.5 6z"/>
              </svg>
            </button>

            <button
              class="dual-icon-button transport-play"
              type="button"
              @click="togglePlay"
              :title="isPlaying ? $t('playback.dual.pause') : $t('playback.dual.play')"
            >
              <svg v-if="!isPlaying" width="22" height="22" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                <polygon points="8,5 19,12 8,19"/>
              </svg>
              <svg v-else width="22" height="22" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                <rect x="6" y="5" width="4" height="14"/>
                <rect x="14" y="5" width="4" height="14"/>
              </svg>
            </button>

            <button
              class="dual-icon-button skip-btn"
              type="button"
              @click="seek(currentTime + 10)"
              title="+10s"
            >
              <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                <path d="M13 6v12l8.5-6L13 6zM12.5 12L4 6v12l8.5-6z"/>
              </svg>
            </button>

            <!-- Named chapter toggle. A bare 18px glyph off in transport-right
                 said nothing about what it opened; this names the chapter you
                 are on and gives the control a real hit area. -->
            <button
              v-if="hasChapters"
              class="chapter-trigger"
              :class="{ 'is-open': slidesStripOpen }"
              type="button"
              :aria-expanded="slidesStripOpen"
              :title="$t('playback.slideChapters')"
              @click="toggleSlidesStrip"
            >
              <svg class="chapter-trigger-icon" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                <rect x="3" y="4" width="18" height="12" rx="2"/>
                <path d="M7 20h10"/>
                <path d="M8 8h5M8 11h8"/>
              </svg>
              <span class="chapter-trigger-label">{{ chapterTriggerLabel }}</span>
              <svg class="chapter-trigger-chevron" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                <polyline points="9 18 15 12 9 6"/>
              </svg>
            </button>

            <!-- Opens to the side: the chevron turns back, not down. -->
            <button
              v-if="hasSubtitles"
              class="chapter-trigger chapter-trigger--side"
              :class="{ 'is-open': transcriptOpen }"
              type="button"
              :aria-expanded="transcriptOpen"
              :title="$t('lectures.transcript')"
              @click="onToggleTranscript"
            >
              <svg class="chapter-trigger-icon" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                <path d="M4 6h16M4 10h11M4 14h16M4 18h9"/>
              </svg>
              <span class="chapter-trigger-label">{{ $t('lectures.transcript') }}</span>
              <svg class="chapter-trigger-chevron" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                <polyline points="9 18 15 12 9 6"/>
              </svg>
            </button>
          </div>

          <div class="transport-right">
            <!-- Captions, when a subtitle file is saved beside this lecture. -->
            <button
              v-if="hasSubtitles"
              class="dual-icon-button captions-button"
              :class="{ active: captionsOn }"
              :aria-pressed="captionsOn"
              type="button"
              :title="$t('playback.dual.captions')"
              @click="toggleCaptions"
            >
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true">
                <rect x="2" y="5" width="20" height="14" rx="2"/>
                <path d="M10.5 10.2a2.2 2.2 0 1 0 0 3.6"/>
                <path d="M17 10.2a2.2 2.2 0 1 0 0 3.6"/>
              </svg>
            </button>

            <!-- Stream mode (moved out of top bar) — icon matches current mode -->
            <div v-if="hasStreamChoices" class="dual-popover-anchor">
              <button
                class="dual-icon-button stream-mode-btn"
                type="button"
                @click="toggleStreamPanel"
                :title="streamModeTitle"
              >
                <!-- Dual: two side-by-side panes (Emby dual-view style) -->
                <svg v-if="streamMode === 'dual'" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                  <rect x="2.5" y="5" width="8.5" height="14" rx="1.5"/>
                  <rect x="13" y="5" width="8.5" height="14" rx="1.5"/>
                </svg>
                <!-- Screen -->
                <svg v-else-if="streamMode === 'screen'" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                  <rect x="2" y="4" width="20" height="13" rx="2"/>
                  <path d="M8 21h8"/>
                  <path d="M12 17v4"/>
                </svg>
                <!-- Camera -->
                <svg v-else width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                  <path d="M23 7l-7 5 7 5V7z"/>
                  <rect x="1" y="5" width="15" height="14" rx="2"/>
                </svg>
              </button>
              <div v-if="showStreamPanel" class="dual-popover dual-speed-popover">
                <button
                  type="button"
                  class="dual-popover-option stream-hybrid-option"
                  :class="{ active: streamMode === 'dual' }"
                  @click="pickStreamMode('dual')"
                >
                  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true">
                    <rect x="2.5" y="5" width="8.5" height="14" rx="1.5"/>
                    <rect x="13" y="5" width="8.5" height="14" rx="1.5"/>
                  </svg>
                  <span>{{ $t('playback.bothStreams') }}</span>
                  <span
                    v-if="dualIsOnline"
                    class="stream-hybrid-info"
                    :title="$t('lectures.bothStreamsOnlineHint')"
                    :aria-label="$t('lectures.bothStreamsOnlineHint')"
                    @click.stop
                  >
                    <svg width="14" height="14" viewBox="0 0 16 16" aria-hidden="true">
                      <circle cx="8" cy="8" r="6.25" fill="none" stroke="currentColor" stroke-width="1.4"/>
                      <circle cx="8" cy="5.15" r="0.85" fill="currentColor"/>
                      <path d="M8 7.25v4" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/>
                    </svg>
                  </span>
                </button>
                <button
                  type="button"
                  class="dual-popover-option stream-hybrid-option"
                  :class="{ active: streamMode === 'screen' }"
                  @click="pickStreamMode('screen')"
                >
                  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true">
                    <rect x="2" y="4" width="20" height="13" rx="2"/>
                    <path d="M8 21h8"/>
                    <path d="M12 17v4"/>
                  </svg>
                  <span>{{ $t('playback.streamScreen') }}</span>
                  <span
                    v-if="screenIsOnline"
                    class="stream-hybrid-info"
                    :title="$t('lectures.streamOnlineHint')"
                    :aria-label="$t('lectures.streamOnlineHint')"
                    @click.stop
                  >
                    <svg width="14" height="14" viewBox="0 0 16 16" aria-hidden="true">
                      <circle cx="8" cy="8" r="6.25" fill="none" stroke="currentColor" stroke-width="1.4"/>
                      <circle cx="8" cy="5.15" r="0.85" fill="currentColor"/>
                      <path d="M8 7.25v4" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/>
                    </svg>
                  </span>
                </button>
                <button
                  type="button"
                  class="dual-popover-option stream-hybrid-option"
                  :class="{ active: streamMode === 'camera' }"
                  @click="pickStreamMode('camera')"
                >
                  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true">
                    <path d="M23 7l-7 5 7 5V7z"/>
                    <rect x="1" y="5" width="15" height="14" rx="2"/>
                  </svg>
                  <span>{{ $t('playback.streamCamera') }}</span>
                  <span
                    v-if="cameraIsOnline"
                    class="stream-hybrid-info"
                    :title="$t('lectures.streamOnlineHint')"
                    :aria-label="$t('lectures.streamOnlineHint')"
                    @click.stop
                  >
                    <svg width="14" height="14" viewBox="0 0 16 16" aria-hidden="true">
                      <circle cx="8" cy="8" r="6.25" fill="none" stroke="currentColor" stroke-width="1.4"/>
                      <circle cx="8" cy="5.15" r="0.85" fill="currentColor"/>
                      <path d="M8 7.25v4" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/>
                    </svg>
                  </span>
                </button>
              </div>
            </div>

            <!-- Dual audio source -->
            <div v-if="isDualMode || hasMicAudio" class="dual-popover-anchor">
              <button
                class="dual-icon-button"
                type="button"
                @click="toggleAudioPanel"
                :title="$t('playback.dual.audioSource')"
              >
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true">
                  <path d="M4 14v-2a8 8 0 0 1 16 0v2"/>
                  <rect x="3" y="14" width="4" height="6" rx="1.5"/>
                  <rect x="17" y="14" width="4" height="6" rx="1.5"/>
                </svg>
              </button>
              <div v-if="showAudioPanel" class="dual-popover dual-speed-popover">
                <!-- In single mode there is no screen/camera choice, so the
                     video's own track is offered as one option. Rows mirror
                     the stream picker: icon, label, circle-i when online. -->
                <template v-if="isDualMode">
                  <button
                    type="button"
                    class="dual-popover-option stream-hybrid-option"
                    :class="{ active: dualAudioSource === 'screen' }"
                    @click="setAudio('screen')"
                  >
                    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true">
                      <rect x="2" y="4" width="20" height="13" rx="2"/>
                      <path d="M8 21h8"/>
                      <path d="M12 17v4"/>
                    </svg>
                    <span>{{ $t('playback.dual.screenAudio') }}</span>
                    <span
                      v-if="screenIsOnline"
                      class="stream-hybrid-info"
                      :title="$t('lectures.streamOnlineHint')"
                      :aria-label="$t('lectures.streamOnlineHint')"
                      @click.stop
                    >
                      <svg width="14" height="14" viewBox="0 0 16 16" aria-hidden="true">
                        <circle cx="8" cy="8" r="6.25" fill="none" stroke="currentColor" stroke-width="1.4"/>
                        <circle cx="8" cy="5.15" r="0.85" fill="currentColor"/>
                        <path d="M8 7.25v4" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/>
                      </svg>
                    </span>
                  </button>
                  <button
                    type="button"
                    class="dual-popover-option stream-hybrid-option"
                    :class="{ active: dualAudioSource === 'camera' }"
                    @click="setAudio('camera')"
                  >
                    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true">
                      <path d="M23 7l-7 5 7 5V7z"/>
                      <rect x="1" y="5" width="15" height="14" rx="2"/>
                    </svg>
                    <span>{{ $t('playback.dual.cameraAudio') }}</span>
                    <span
                      v-if="cameraIsOnline"
                      class="stream-hybrid-info"
                      :title="$t('lectures.streamOnlineHint')"
                      :aria-label="$t('lectures.streamOnlineHint')"
                      @click.stop
                    >
                      <svg width="14" height="14" viewBox="0 0 16 16" aria-hidden="true">
                        <circle cx="8" cy="8" r="6.25" fill="none" stroke="currentColor" stroke-width="1.4"/>
                        <circle cx="8" cy="5.15" r="0.85" fill="currentColor"/>
                        <path d="M8 7.25v4" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/>
                      </svg>
                    </span>
                  </button>
                </template>
                <button
                  v-else
                  type="button"
                  class="dual-popover-option stream-hybrid-option"
                  :class="{ active: dualAudioSource !== 'mic' }"
                  @click="setAudio(streamMode === 'camera' ? 'camera' : 'screen')"
                >
                  <svg v-if="streamMode === 'camera'" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true">
                    <path d="M23 7l-7 5 7 5V7z"/>
                    <rect x="1" y="5" width="15" height="14" rx="2"/>
                  </svg>
                  <svg v-else width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true">
                    <rect x="2" y="4" width="20" height="13" rx="2"/>
                    <path d="M8 21h8"/>
                    <path d="M12 17v4"/>
                  </svg>
                  <span>{{ $t('playback.dual.streamAudio') }}</span>
                  <span
                    v-if="streamMode === 'camera' ? cameraIsOnline : screenIsOnline"
                    class="stream-hybrid-info"
                    :title="$t('lectures.streamOnlineHint')"
                    :aria-label="$t('lectures.streamOnlineHint')"
                    @click.stop
                  >
                    <svg width="14" height="14" viewBox="0 0 16 16" aria-hidden="true">
                      <circle cx="8" cy="8" r="6.25" fill="none" stroke="currentColor" stroke-width="1.4"/>
                      <circle cx="8" cy="5.15" r="0.85" fill="currentColor"/>
                      <path d="M8 7.25v4" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/>
                    </svg>
                  </span>
                </button>
                <button
                  v-if="hasMicAudio"
                  type="button"
                  class="dual-popover-option stream-hybrid-option"
                  :class="{ active: dualAudioSource === 'mic' }"
                  @click="setAudio('mic')"
                >
                  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true">
                    <rect x="9" y="2" width="6" height="11" rx="3"/>
                    <path d="M5 10v1a7 7 0 0 0 14 0v-1"/>
                    <path d="M12 18v4"/>
                  </svg>
                  <span>{{ $t('playback.dual.micAudio') }}</span>
                  <span
                    v-if="micIsOnline"
                    class="stream-hybrid-info"
                    :title="$t('lectures.streamOnlineHint')"
                    :aria-label="$t('lectures.streamOnlineHint')"
                    @click.stop
                  >
                    <svg width="14" height="14" viewBox="0 0 16 16" aria-hidden="true">
                      <circle cx="8" cy="8" r="6.25" fill="none" stroke="currentColor" stroke-width="1.4"/>
                      <circle cx="8" cy="5.15" r="0.85" fill="currentColor"/>
                      <path d="M8 7.25v4" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/>
                    </svg>
                  </span>
                </button>
              </div>
            </div>

            <!-- Speed -->
            <div class="dual-popover-anchor">
              <button
                class="dual-speed-button"
                type="button"
                @click="toggleSpeedPanel"
                :title="$t('playback.playbackSpeed')"
              >
                {{ playbackRate }}x
              </button>
              <div v-if="showSpeedPanel" class="dual-popover dual-speed-popover custom-scrollbar">
                <button
                  v-for="rate in playbackRateOptions"
                  :key="rate"
                  type="button"
                  class="dual-popover-option"
                  :class="{ active: Number(playbackRate) === rate }"
                  @click="setRate(rate)"
                >
                  <span>{{ rate }}x</span>
                </button>
              </div>
            </div>

            <button
              v-if="isDualMode"
              class="dual-icon-button"
              type="button"
              @click="toggleOrder"
              :title="$t('playback.dual.swapOrder')"
            >
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true">
                <path d="M7 7h11l-4-4"/>
                <path d="M17 17H6l4 4"/>
              </svg>
            </button>

            <button
              class="dual-icon-button"
              type="button"
              @click="toggleFullscreen"
              :title="$t('playback.dual.fullscreen')"
            >
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true">
                <path d="M8 3H5a2 2 0 0 0-2 2v3"/>
                <path d="M16 3h3a2 2 0 0 1 2 2v3"/>
                <path d="M8 21H5a2 2 0 0 1-2-2v-3"/>
                <path d="M16 21h3a2 2 0 0 0 2-2v-3"/>
              </svg>
            </button>
          </div>
        </div>
      </div>
      </div>

      <!-- Beside the picture, so the slides strip along the bottom stays free;
           inside the stage, so it comes along into fullscreen. -->
      <LectureTranscriptPanel
        v-if="showTranscript"
        :cues="cues"
        :current-index="currentCueIndex"
        :format-time="formatTime"
        @seek="seekToCue"
        @close="toggleTranscript"
        @width="transcriptWidth = $event"
      />
    </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { courseTermKey } from '@common/searchSources'
import { activeDialog } from '@shared/ui/dialog'
import { isPressable } from '@features/video/useVideoKeyboard'
import { vReleasePointerFocus } from '@features/video/releasePointerFocus'
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import {
  canShowDual,
  formatLibrarySemester,
  isCameraOnline,
  isScreenOnline,
  type LibraryCourse,
  type LibrarySession,
  type LocalStreamMode,
} from '@features/lectures/libraryModel'
import { formatEpisodeToken } from '@common/lectureVideoNaming'
import { useLocalLecturePlayer, type DualAudioSource } from '@features/lectures/useLocalLecturePlayer'
import { useLectureSlideChapters } from '@features/lectures/useLectureSlideChapters'
import { navigationStore } from '@features/course/navigationStore'
import { tabStore } from '@features/course/tabStore'
import { useLectureSubtitles } from '@features/lectures/useLectureSubtitles'
import LectureSlideStrip from './LectureSlideStrip.vue'
import LectureTranscriptPanel from './LectureTranscriptPanel.vue'
import BufferingOverlay from '@renderer/components/video/BufferingOverlay.vue'
import { overrides } from '@shared/overrideRegistry'
import { createLogger } from '@shared/utils/logger'

const log = createLogger('LecturePlayerView')

const props = defineProps<{
  course: LibraryCourse
  session: LibrarySession
  initialMode: LocalStreamMode
}>()

const emit = defineEmits<{
  (e: 'back'): void
}>()

const {
  streamMode,
  isPlaying,
  isLoading,
  isBuffering,
  currentTime,
  duration,
  volume,
  isMuted,
  effectiveVolume,
  playbackRate,
  playbackRateOptions,
  dualAudioSource,
  isOrderSwapped,
  errorMessage,
  failedPaths,
  isDualMode,
  canSeek,
  seekProgress,
  volumeProgress,
  bindScreenEl,
  bindCameraEl,
  bindSingleEl,
  bindMicEl,
  hasMicAudio,
  open,
  syncSession,
  setStreamMode,
  pause,
  togglePlay,
  seek,
  setVolume,
  toggleMute,
  setPlaybackRate,
  setDualAudioSource,
  toggleOrder,
  destroy,
  onTimeUpdate,
  onPlayStateChanged,
} = useLocalLecturePlayer({
  course: () => ({
    courseId: String(props.course.courseId),
    term: courseTermKey({ school_year: props.course.schoolYear, semester: props.course.semester }),
  }),
})

// Pause local lecture playback whenever leaving the Lectures page (e.g. navigating to Home/Search or opening a tab).
const isPageActive = computed(
  () => navigationStore.activeNav.value === 'lectures' && tabStore.state.activeTabId === null,
)

watch(isPageActive, (active) => {
  if (!active) {
    pause()
  }
})

const courseIdRef = computed(() => props.course.courseId)
const sessionIdRef = computed(() => props.session.sessionId)
const {
  chapters,
  hasChapters,
  activeChapterId,
  thumbnailMap,
  loadThumbnail,
} = useLectureSlideChapters(courseIdRef, sessionIdRef, currentTime, duration)

// Open by default once chapters are available for this session; user can hide via transport button.
const slidesStripOpen = ref(true)
watch(hasChapters, (available) => {
  if (available) slidesStripOpen.value = true
})

// Name the chapter being watched, as the strip card does; before the first one
// resolves there is nothing to name, so fall back to the generic label.
const chapterTriggerLabel = computed(() => {
  const active = chapters.value.find(c => c.id === activeChapterId.value)
  return active
    ? t('playback.slideOrdinal', { number: String(active.index + 1).padStart(2, '0') })
    : t('playback.slideChapters')
})

const subtitlePath = computed(() => props.session.subtitles?.path)
const {
  cues,
  hasSubtitles,
  currentIndex: currentCueIndex,
  caption,
  captionsOn,
  transcriptOpen,
  toggleCaptions,
  toggleTranscript,
} = useLectureSubtitles(subtitlePath, currentTime)

/** The column's dragged width; null keeps the stylesheet's default share. */
const transcriptWidth = ref<number | null>(null)

const showTranscript = computed(() => hasSubtitles.value && transcriptOpen.value)

// A hair past the cue's start, so the row clicked is the row marked.
const seekToCue = (seconds: number) => seek(seconds + 0.01)

const rootEl = ref<HTMLElement | null>(null)
const stageEl = ref<HTMLElement | null>(null)

// The controls' height changes with the slides strip, so the captions ask.
const bottomOverlayEl = ref<HTMLElement | null>(null)
const bottomOverlayHeight = ref(0)
const overlayObserver = new ResizeObserver(() => {
  bottomOverlayHeight.value = bottomOverlayEl.value?.offsetHeight ?? 0
})

const setScreenRef = (el: unknown) => {
  bindScreenEl((el as HTMLVideoElement | null) ?? null)
}
const setCameraRef = (el: unknown) => {
  bindCameraEl((el as HTMLVideoElement | null) ?? null)
}
const setSingleRef = (el: unknown) => {
  bindSingleEl((el as HTMLVideoElement | null) ?? null)
}
const setMicRef = (el: unknown) => {
  bindMicEl((el as HTMLAudioElement | null) ?? null)
}

const seToken = computed(() => {
  const s = formatLibrarySemester(props.course.semester)
  const e = formatEpisodeToken(props.session.episode)
  return [s, e].filter(Boolean).join('')
})

const episodeLine = computed(() => {
  const se = seToken.value
  const title = props.session.title || ''
  if (se && title) return `${se} · ${title}`
  if (se) return se
  return title || props.course.title
})

const headerTitle = computed(() => `${episodeLine.value} — ${props.course.title}`)
const hasStreamChoices = computed(() => canShowDual(props.session))
const dualIsOnline = computed(() => isScreenOnline(props.session) || isCameraOnline(props.session))
const screenIsOnline = computed(() => isScreenOnline(props.session))
const cameraIsOnline = computed(() => isCameraOnline(props.session))
// The mic track is online when no local `.aac` backs it (see `micSrc`).
const micIsOnline = computed(() => hasMicAudio.value && !props.session?.audio)
const cameraOrder = computed(() => (isOrderSwapped.value ? 2 : 1))
const screenOrder = computed(() => (isOrderSwapped.value ? 1 : 2))

const { t } = useI18n()
const streamModeTitle = computed(() => {
  if (streamMode.value === 'dual') return t('playback.bothStreams')
  if (streamMode.value === 'camera') return t('playback.streamCamera')
  return t('playback.streamScreen')
})

const cameraPaneLabel = computed(() => {
  const base = t('playback.streamCamera')
  return cameraIsOnline.value ? `${base} (${t('lectures.streamOnline')})` : base
})
const screenPaneLabel = computed(() => {
  const base = t('playback.streamScreen')
  return screenIsOnline.value ? `${base} (${t('lectures.streamOnline')})` : base
})

const fileNameOf = (path: string): string => path.split(/[\\/]/).pop() ?? path

// Controls auto-hide
const controlsVisible = ref(true)
const pointerOverControls = ref(false)
let hideTimer: ReturnType<typeof setTimeout> | null = null

// Keyboard focus in the bar keeps it up, as the pointer does.
const onControlsFocusIn = () => {
  pointerOverControls.value = true
  showControls()
}
const onControlsFocusOut = (event: FocusEvent) => {
  const bar = event.currentTarget as HTMLElement
  if (event.relatedTarget instanceof Node && bar.contains(event.relatedTarget)) return
  pointerOverControls.value = false
  showControls()
}

const showControls = () => {
  controlsVisible.value = true
  if (hideTimer) clearTimeout(hideTimer)
  if (!pointerOverControls.value && isPlaying.value) {
    hideTimer = setTimeout(() => {
      if (!pointerOverControls.value) controlsVisible.value = false
    }, 2500)
  }
}

/** Clear of the controls while they show (their top 28px is only a fade), else near the edge. */
const captionBottom = computed(() =>
  controlsVisible.value || !isPlaying.value ? Math.max(24, bottomOverlayHeight.value - 16) : 24,
)

const onToggleTranscript = () => {
  toggleTranscript()
  showControls()
}

const toggleSlidesStrip = () => {
  slidesStripOpen.value = !slidesStripOpen.value
  showControls()
}

const onPointerLeave = () => {
  if (isPlaying.value) controlsVisible.value = false
}

const showAudioPanel = ref(false)
const showSpeedPanel = ref(false)
const showStreamPanel = ref(false)

const closePanels = () => {
  showAudioPanel.value = false
  showSpeedPanel.value = false
  showStreamPanel.value = false
}

const toggleAudioPanel = () => {
  showAudioPanel.value = !showAudioPanel.value
  showSpeedPanel.value = false
  showStreamPanel.value = false
}
const toggleSpeedPanel = () => {
  showSpeedPanel.value = !showSpeedPanel.value
  showAudioPanel.value = false
  showStreamPanel.value = false
}
const toggleStreamPanel = () => {
  showStreamPanel.value = !showStreamPanel.value
  showAudioPanel.value = false
  showSpeedPanel.value = false
}
const setAudio = (source: DualAudioSource) => {
  setDualAudioSource(source)
  showAudioPanel.value = false
}
const setRate = (rate: number) => {
  setPlaybackRate(rate)
  showSpeedPanel.value = false
}
const pickStreamMode = async (mode: LocalStreamMode) => {
  showStreamPanel.value = false
  await setStreamMode(mode)
  await nextTick()
}

const formatTime = (seconds: number): string => {
  if (!Number.isFinite(seconds) || seconds < 0) return '0:00'
  const s = Math.floor(seconds)
  const h = Math.floor(s / 3600)
  const m = Math.floor((s % 3600) / 60)
  const r = s % 60
  if (h > 0) return `${h}:${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}`
  return `${m}:${String(r).padStart(2, '0')}`
}

onMounted(async () => {
  await nextTick()
  await open(props.session, props.initialMode, true)
  // Space/arrows target this root; preventScroll so focus cannot nudge the title bar.
  rootEl.value?.focus({ preventScroll: true })
  showControls()
  if (bottomOverlayEl.value) overlayObserver.observe(bottomOverlayEl.value)
})

onBeforeUnmount(() => {
  if (hideTimer) clearTimeout(hideTimer)
  overlayObserver.disconnect()
  destroy()
})

watch(
  () => props.session.sessionId,
  async () => {
    await nextTick()
    await open(props.session, props.initialMode, true)
  },
)

watch(
  () => props.session,
  (next) => {
    syncSession(next)
  },
)

watch(isPlaying, (playing) => {
  if (playing) showControls()
  else controlsVisible.value = true
})

const onSeekInput = (event: Event) => {
  seek(Number((event.target as HTMLInputElement).value))
}

const onVolumeInput = (event: Event) => {
  setVolume(Number((event.target as HTMLInputElement).value))
}

const openExternally = async (filePath: string) => {
  try {
    await window.electronAPI.lectures.openExternally(filePath)
  } catch (error) {
    log.error('openExternally failed', error)
  }
}

const reveal = async (filePath: string) => {
  try {
    await window.electronAPI.lectures.reveal(filePath)
  } catch (error) {
    log.error('reveal failed', error)
  }
}

const toggleFullscreen = async () => {
  const el = stageEl.value || rootEl.value
  if (!el) return
  try {
    if (document.fullscreenElement) await document.exitFullscreen()
    else await el.requestFullscreen()
  } catch (error) {
    log.warn('fullscreen failed', error)
  }
}

const onKeydown = (event: KeyboardEvent) => {
  const tag = (event.target as HTMLElement)?.tagName
  if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA') return
  if (activeDialog()) return
  // Space on a focused control presses that control.
  if (event.code === 'Space' && event.target instanceof Element && isPressable(event.target)) return

  if (event.code === 'Space') {
    event.preventDefault()
    void togglePlay()
  } else if (event.code === 'ArrowRight') {
    event.preventDefault()
    seek(currentTime.value + (event.shiftKey ? 10 : 5))
  } else if (event.code === 'ArrowLeft') {
    event.preventDefault()
    seek(currentTime.value - (event.shiftKey ? 10 : 5))
  } else if (event.code === 'ArrowUp') {
    event.preventDefault()
    setVolume(volume.value + 0.05)
  } else if (event.code === 'ArrowDown') {
    event.preventDefault()
    setVolume(volume.value - 0.05)
  } else if (event.code === 'KeyM') {
    event.preventDefault()
    toggleMute()
  } else if (event.code === 'Escape') {
    if (showAudioPanel.value || showSpeedPanel.value || showStreamPanel.value) {
      closePanels()
      return
    }
    if (!document.fullscreenElement) emit('back')
  }
}
</script>

<style scoped src="../video/playerControlBar.css"></style>

<style scoped>
.lecture-player {
  /* Percent of the player's width, which the bar, the stage and the column share. */
  --transcript-width: clamp(260px, 30%, 380px);
  position: relative;
  display: flex;
  height: 100%;
  min-height: 0;
  background: #000;
  color: #f5f5f5;
  outline: none;
  overflow: hidden;
}

.lecture-player.controls-hidden {
  cursor: none;
}

.player-main {
  position: relative;
  flex: 1;
  min-width: 0;
  min-height: 0;
  display: flex;
  flex-direction: column;
}

/* ── Top bar ─────────────────────────────────────────────────────── */
.top-bar {
  position: absolute;
  top: 0;
  left: 0;
  right: 0;
  z-index: var(--z-player-overlay);
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 14px 16px 28px;
  background: linear-gradient(180deg, rgba(0, 0, 0, 0.72) 0%, rgba(0, 0, 0, 0.28) 55%, transparent 100%);
  transition: opacity 0.2s ease;
}

/* The transcript column takes the stage's right edge; the bar and the error
   notice stop where it starts (same width rule as the column itself). */
.top-bar.beside-transcript {
  right: var(--transcript-width);
}

.player-error.beside-transcript {
  right: calc(var(--transcript-width) + 16px);
}

.top-bar.controls-hidden {
  opacity: 0;
  pointer-events: none;
}

.top-back {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 36px;
  height: 36px;
  border: none;
  border-radius: 50%;
  background: rgba(255, 255, 255, 0.1);
  color: #fff;
  cursor: pointer;
  flex-shrink: 0;
  transition: background 0.15s;
}

.top-back:hover {
  background: rgba(255, 255, 255, 0.18);
}

.top-titles {
  flex: 1;
  min-width: 0;
}

.top-episode {
  font-size: 14px;
  font-weight: 650;
  color: #fff;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  text-shadow: 0 1px 3px rgba(0, 0, 0, 0.55);
}

.top-course {
  font-size: 12px;
  color: rgba(255, 255, 255, 0.72);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  margin-top: 1px;
}

.top-right {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-shrink: 0;
}

.top-volume :deep(.dual-icon-button),
.top-volume .dual-icon-button {
  color: #f5f5f5;
}

/* ── Errors ──────────────────────────────────────────────────────── */
.player-error {
  position: absolute;
  top: 64px;
  left: 16px;
  right: 16px;
  z-index: var(--z-player-chrome);
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 10px 12px;
  border-radius: 10px;
  background: color-mix(in srgb, var(--danger) 22%, rgba(0, 0, 0, 0.75));
  border: 1px solid color-mix(in srgb, var(--danger) 50%, transparent);
  color: #fff;
  font-size: 12px;
}

.player-error-actions {
  display: flex;
  gap: 6px;
  flex-wrap: wrap;
}

/* ── Stage ───────────────────────────────────────────────────────── */
.stage {
  position: relative;
  flex: 1;
  min-height: 0;
  display: flex;
  background: #000;
}

/* The picture and everything floating over it; the transcript column, when
   open, is its sibling to the right. */
.stage-main {
  position: relative;
  flex: 1;
  min-width: 0;
  min-height: 0;
  display: flex;
  flex-direction: column;
  /* The captions size themselves off the picture's width. */
  container-type: inline-size;
}

/* Same look as the Yanhe 2.0 player's captions. */
.caption-layer {
  position: absolute;
  left: 0;
  right: 0;
  z-index: var(--z-sticky);
  display: flex;
  justify-content: center;
  padding: 0 5%;
  pointer-events: none;
  transition: bottom 0.2s ease;
}

.caption-text {
  max-width: 100%;
  padding: 4px 12px;
  border-radius: 4px;
  background-color: rgba(0, 0, 0, 0.72);
  color: var(--text-on-fill);
  font-size: clamp(15px, 2.2cqw, 28px);
  line-height: 1.4;
  text-align: center;
}

.dual-video-grid {
  flex: 1;
  min-height: 0;
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
  gap: 1px;
  background: #111;
}

.dual-video-panel {
  position: relative;
  min-width: 0;
  min-height: 0;
  background: #000;
  display: flex;
  align-items: center;
  justify-content: center;
}

.dual-video-label {
  position: absolute;
  top: 12px;
  left: 12px;
  z-index: var(--z-float);
  padding: 4px 8px;
  border-radius: 4px;
  background: rgba(0, 0, 0, 0.65);
  color: #fff;
  font-size: 12px;
  font-weight: 600;
  pointer-events: none;
}

.dual-video-player {
  width: 100%;
  height: 100%;
  min-height: 0;
  object-fit: contain;
  display: block;
  background: #000;
}

.single-stage {
  flex: 1;
  min-height: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  background: #000;
}

.single-video-player {
  width: 100%;
  height: 100%;
}

/* ── Bottom overlay ──────────────────────────────────────────────── */
.bottom-overlay {
  position: absolute;
  left: 0;
  right: 0;
  bottom: 0;
  z-index: var(--z-overlay);
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding: 28px 16px 12px;
  background: linear-gradient(180deg, transparent 0%, rgba(0, 0, 0, 0.55) 35%, rgba(0, 0, 0, 0.88) 100%);
  transition: opacity 0.2s ease;
}

.bottom-overlay.controls-hidden {
  opacity: 0;
  pointer-events: none;
}

.meta-row {
  display: flex;
  align-items: flex-end;
  justify-content: space-between;
  gap: 12px;
  min-width: 0;
  padding: 0 2px;
}

.meta-left {
  min-width: 0;
  flex: 1;
}

.meta-episode {
  font-size: 13px;
  font-weight: 650;
  color: #fff;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  text-shadow: 0 1px 3px rgba(0, 0, 0, 0.55);
}

.meta-course {
  font-size: 11px;
  color: rgba(255, 255, 255, 0.7);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  margin-top: 1px;
}

.meta-time {
  flex-shrink: 0;
  font-size: 12px;
  font-variant-numeric: tabular-nums;
  color: rgba(255, 255, 255, 0.85);
  text-shadow: 0 1px 2px rgba(0, 0, 0, 0.6);
}

.meta-time-sep {
  opacity: 0.55;
  margin: 0 2px;
}

.seek-bar {
  width: 100%;
}

.transport-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  min-height: 36px;
}

.transport-left,
.transport-right {
  display: flex;
  align-items: center;
  gap: 6px;
}

.transport-play {
  width: 36px !important;
  height: 36px !important;
}

.stream-mode-btn {
  /* icon-only — matches dual-icon-button sizing */
}

.stream-hybrid-option {
  white-space: nowrap;
}

.stream-hybrid-info {
  display: inline-flex;
  align-items: center;
  color: rgba(255, 255, 255, 0.55);
  cursor: help;
}

.stream-hybrid-info:hover {
  color: rgba(255, 255, 255, 0.92);
}

/* Named chapter toggle in the transport row (fixed-dark chrome: white ink,
   white alphas — never theme tokens, which flip with the app theme). */
.chapter-trigger {
  display: flex;
  align-items: center;
  gap: 6px;
  max-width: 220px;
  min-height: 28px;
  margin-left: 4px;
  padding: 4px 8px 4px 10px;
  border: none;
  border-radius: 100px;
  background: rgba(255, 255, 255, 0.12);
  color: var(--text-on-fill);
  font-family: inherit;
  font-size: 13px;
  font-weight: 600;
  cursor: pointer;
}

.chapter-trigger:hover {
  background: rgba(255, 255, 255, 0.22);
}

/* Open state has to stay legible as a state AND still answer a hover, so it
   sits a step above the resting fill and lifts again on its own hover. */
.chapter-trigger.is-open {
  background: rgba(255, 255, 255, 0.26);
}

.chapter-trigger.is-open:hover {
  background: rgba(255, 255, 255, 0.38);
}

.chapter-trigger-icon,
.chapter-trigger-chevron {
  flex-shrink: 0;
}

.chapter-trigger-chevron {
  opacity: 0.7;
  transition: transform 0.18s ease;
}

/* Points down while the strip it discloses is showing. */
.chapter-trigger.is-open .chapter-trigger-chevron {
  transform: rotate(90deg);
}

.chapter-trigger--side.is-open .chapter-trigger-chevron {
  transform: rotate(180deg);
}

.chapter-trigger-label {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.dual-icon-button.is-active-control {
  color: var(--text-on-fill);
  background: rgba(255, 255, 255, 0.18);
}

.stage:fullscreen {
  background: #000;
  /* The window's title bar is a drag region, and it stays one under a
     fullscreen element: clicks in the top strip of the screen go to it and not
     to what is drawn there (the transcript's close button). Take the strip back. */
  -webkit-app-region: no-drag;
}

.stage:fullscreen .dual-video-grid,
.stage:fullscreen .single-stage {
  flex: 1;
}

@media (max-width: 800px) {
  .dual-video-grid {
    grid-template-columns: 1fr;
    grid-template-rows: 1fr 1fr;
  }

  .top-course {
    display: none;
  }
}
</style>
