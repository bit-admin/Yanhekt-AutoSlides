<template>
  <div class="playback-page" :class="{ 'cinema-mode': isCinemaMode }">
    <div ref="playbackWrapper" class="playback-content-wrapper">
      <!-- Left Column: Video + Meta Details -->
      <div class="main-video-section">
        <!-- Video Player Panel -->
        <div class="player-panel-container" :class="{ 'is-error': !!error && !loading }">
          <div v-if="loading" class="player-loading-state">
            <div class="spinner spinner--lg"></div>
            <p>{{ $t('playback.loadingVideoStreams') }}</p>
          </div>

          <div v-else-if="error" class="player-loading-state error-state">
            <svg class="error-state-icon" width="48" height="48" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
              <circle cx="12" cy="12" r="10"/>
              <line x1="15" y1="9" x2="9" y2="15"/>
              <line x1="9" y1="9" x2="15" y2="15"/>
            </svg>
            <div class="error-details">
              <p class="error-message">
                {{ errorKind === 'relay_offcampus' ? $t('playback.relayBlocked.title') : error }}
              </p>
              <div v-if="errorKind === 'relay_offcampus'" class="error-hint">
                <p>
                  {{ $t('playback.relayBlocked.body', { host: relayHost }) }}
                  <span v-if="relayAsn !== null">{{ $t('playback.relayBlocked.network', { asn: relayAsn }) }}</span>
                  {{ $t('playback.relayBlocked.advice') }}
                </p>
                <div class="error-hint-actions">
                  <a
                    class="error-hint-link"
                    :href="relayOrigin"
                    target="_blank"
                    rel="noopener noreferrer"
                  >{{ $t('playback.relayBlocked.checkConnection') }} ↗</a>
                  <button type="button" class="error-hint-link" @click="showRelayFeedback = true">
                    {{ $t('playback.relayBlocked.sendFeedback') }}
                  </button>
                </div>
              </div>
              <div v-if="lastPlaybackPosition > 0" class="error-info">
                <p class="playback-position">
                  <strong>{{ $t('playback.lastPlayedPosition') }}</strong> {{ formatPlaybackTime(Math.floor(lastPlaybackPosition)) }}
                </p>
              </div>
            </div>
            <FeedbackModal v-if="showRelayFeedback" @close="showRelayFeedback = false" />
          </div>

          <div v-else-if="playbackData" class="video-content">
            <div class="player-panel">
              <p v-if="fallbackMessage" class="empty-stream-notice" role="status">{{ fallbackMessage }}</p>
              <p v-if="emptyStreamNotice" class="empty-stream-notice" role="status">{{ emptyStreamNotice }}</p>
              <!--
                Classroom mic track. One element for BOTH modes, deliberately
                outside the single/dual v-if so it survives a mode switch — a
                remount would drop the ref, restart the ~100MB fetch and lose
                the play position. Rendered only when this lecture actually
                has a mic track.
              -->
              <audio
                v-if="hasMicAudio"
                ref="micAudioPlayer"
                preload="auto"
                class="mic-audio-track"
              ></audio>

              <!-- Single-stream player -->
              <div
                v-if="!isDualStreamSelected"
                ref="singleVideoContainer"
                class="video-container"
                :class="{ 'is-fullscreen': isSingleFullscreen, 'controls-hidden': !controlsVisible }"
                @mousemove="showControls"
                @mouseleave="onPlayerPointerLeave"
              >
                <video
                  ref="videoPlayer"
                  class="video-player"
                  preload="metadata"
                  playsinline
                  crossorigin="anonymous"
                  @error="onVideoError"
                  @canplay="onCanPlay"
                  @ended="onEnded"
                  @volumechange="preventUnmute"
                  @enterpictureinpicture="onEnterPictureInPicture"
                  @leavepictureinpicture="onLeavePictureInPicture"
                >
                  {{ $t('playback.browserNotSupported') }}
                </video>

                <div v-if="isRetrying" class="retry-indicator">
                  <div class="retry-spinner"></div>
                  <span>{{ retryMessage }}</span>
                </div>

                <div v-else-if="isVideoLoading" class="warming-overlay">
                  <div class="warming-spinner"></div>
                  <p class="warming-title">{{ $t('playback.warming.title') }}</p>
                  <p v-if="props.mode === 'recorded'" class="warming-hint">{{ $t('playback.warming.hint') }}</p>
                </div>

                <div v-else-if="isSeekBuffering" class="warming-overlay seek-buffering-overlay">
                  <div class="warming-spinner"></div>
                  <p class="warming-title">{{ $t('playback.buffering') }}</p>
                </div>

                <div v-if="captionText && !isPictureInPicture" class="caption-layer" :class="{ 'above-controls': controlsVisible }">
                  <span class="caption-text">{{ captionText }}</span>
                </div>

                <SingleStreamControls
                  :mode="props.mode"
                  :is-playing="isPlaying"
                  :controls-visible="controlsVisible"
                  :should-disable-controls="false"
                  :should-video-mute="shouldVideoMute"
                  :current-time="singleCurrentTime"
                  :duration="singleDuration"
                  :can-seek="singleCanSeek"
                  :seek-progress="singleSeekProgress"
                  :effective-volume="singleEffectiveVolume"
                  :volume-progress="singleVolumeProgress"
                  :is-muted="singleIsMuted"
                  :current-playback-rate="currentPlaybackRate"
                  :playback-rate-options="playbackRateOptions"
                  :show-speed-panel="showSpeedPanel"
                  :show-more-panel="showDualMorePanel"
                  :is-fullscreen="isSingleFullscreen"
                  :is-cinema-mode="isCinemaMode"
                  :is-picture-in-picture="isPictureInPicture"
                  :video-player-ready="!!videoPlayer"
                  :format-time="formatPlaybackTime"
                  :chapters="serverSlides.chapters.value"
                  :active-chapter-id="serverSlides.activeChapterId.value"
                  :strip-open="chaptersOpen"
                  :strip-inline="!chaptersAsSheet"
                  :has-mic-audio="hasMicAudio"
                  :show-audio-panel="showDualAudioPanel"
                  :audio-source="singleAudioSource"
                  :captions-available="transcript.available.value"
                  :captions-on="transcript.captionsOn.value"
                  @toggle-captions="transcript.toggleCaptions()"
                  @toggle-playback="toggleSinglePlayback"
                  @toggle-audio-panel="toggleDualAudioPanel"
                  @set-audio-source="setSingleAudio"
                  @seek-input="onSingleSeekInput"
                  @seek-chapter="seekToChapter"
                  @toggle-strip="toggleChapters"
                  @volume-input="applySingleVolume"
                  @toggle-mute="toggleSingleMute"
                  @toggle-speed-panel="toggleSpeedPanel"
                  @set-playback-rate="setPlaybackRateFromPanel"
                  @toggle-fullscreen="toggleSingleFullscreen"
                  @toggle-more-panel="toggleDualMorePanel"
                  @toggle-cinema="toggleCinemaFromMenu"
                  @toggle-pip="togglePipFromMenu"
                  @pointer-over-controls="pointerOverControls = $event"
                />
              </div>

              <!-- Dual-stream player -->
              <div
                v-else
                ref="dualVideoContainer"
                class="dual-playback-shell"
                :class="{ 'is-fullscreen': isDualFullscreen, 'controls-hidden': !controlsVisible }"
                @mousemove="showControls"
                @mouseleave="onPlayerPointerLeave"
              >
                <div class="video-container dual-video-container">
                  <div class="dual-video-grid">
                    <div class="dual-video-panel" :style="{ order: cameraPanelOrder }">
                      <div class="dual-video-label">{{ $t('playback.streamCamera') }}</div>
                      <video
                        ref="cameraVideoPlayer"
                        class="dual-video-player"
                        preload="metadata"
                        playsinline
                        crossorigin="anonymous"
                        @timeupdate="onDualClockUpdate"
                        @play="onDualPlayStateChanged"
                        @pause="onDualPlayStateChanged"
                        @ended="onDualEnded"
                        @volumechange="preventDualUnmute"
                      >
                        {{ $t('playback.browserNotSupported') }}
                      </video>
                    </div>
                    <div class="dual-video-panel" :style="{ order: screenPanelOrder }">
                      <div class="dual-video-label">{{ $t('playback.streamScreen') }}</div>
                      <video
                        ref="screenVideoPlayer"
                        class="dual-video-player"
                        preload="metadata"
                        playsinline
                        crossorigin="anonymous"
                        @timeupdate="onDualClockUpdate"
                        @play="onDualPlayStateChanged"
                        @pause="onDualPlayStateChanged"
                        @ended="onDualEnded"
                        @volumechange="preventDualUnmute"
                      >
                        {{ $t('playback.browserNotSupported') }}
                      </video>
                    </div>
                  </div>

                  <div v-if="isRetrying" class="retry-indicator">
                    <div class="retry-spinner"></div>
                    <span>{{ retryMessage }}</span>
                  </div>

                  <div v-else-if="isVideoLoading" class="warming-overlay">
                    <div class="warming-spinner"></div>
                    <p class="warming-title">{{ $t('playback.warming.title') }}</p>
                    <p v-if="props.mode === 'recorded'" class="warming-hint">{{ $t('playback.warming.hint') }}</p>
                  </div>

                  <div v-else-if="isSeekBuffering" class="warming-overlay seek-buffering-overlay">
                    <div class="warming-spinner"></div>
                    <p class="warming-title">{{ $t('playback.buffering') }}</p>
                  </div>
                  <div v-if="captionText" class="caption-layer">
                    <span class="caption-text">{{ captionText }}</span>
                  </div>
                </div>

                <div
                  class="dual-controls-section"
                  :class="{ 'controls-hidden': !controlsVisible }"
                  @mouseenter="pointerOverControls = true"
                  @mouseleave="pointerOverControls = false"
                >
                  <SlideChapterStrip
                    v-if="serverSlides.hasChapters.value && slidesStripOpen && !chaptersAsSheet"
                    :chapters="serverSlides.chapters.value"
                    :active-chapter-id="serverSlides.activeChapterId.value"
                    @seek="seekToChapter"
                  />

                  <SlideChapterTrigger
                    v-if="serverSlides.hasChapters.value && chaptersAsSheet"
                    :chapters="serverSlides.chapters.value"
                    :active-chapter-id="serverSlides.activeChapterId.value"
                    :open="chaptersOpen"
                    @toggle="toggleChapters"
                  />

                  <div class="dual-controls-main-row">
                    <div class="dual-controls-left">
                      <button
                        class="dual-icon-button"
                        @click="toggleDualPlayback"
                        :title="isPlaying ? $t('playback.dual.pause') : $t('playback.dual.play')"
                      >
                        <svg v-if="!isPlaying" width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                          <polygon points="8,5 19,12 8,19"/>
                        </svg>
                        <svg v-else width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                          <rect x="6" y="5" width="4" height="14"/>
                          <rect x="14" y="5" width="4" height="14"/>
                        </svg>
                      </button>

                      <span class="dual-time">{{ formatPlaybackTime(dualCurrentTime) }} / {{ dualCanSeek ? formatPlaybackTime(dualDuration) : $t('playback.dual.live') }}</span>

                      <SlideChapterTrigger
                        v-if="serverSlides.hasChapters.value && !chaptersAsSheet"
                        inline
                        :chapters="serverSlides.chapters.value"
                        :active-chapter-id="serverSlides.activeChapterId.value"
                        :open="chaptersOpen"
                        @toggle="toggleChapters"
                      />
                    </div>

                    <div class="dual-controls-right">
                      <div class="single-volume">
                        <button
                          class="dual-icon-button"
                          @click="toggleDualMute"
                          :title="dualIsMuted ? $t('playback.unmute') : $t('playback.mute')"
                        >
                          <svg v-if="!dualIsMuted" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true">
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
                          :value="dualEffectiveVolume"
                          :style="{ '--dual-progress': dualVolumeProgress }"
                          :aria-label="$t('playback.volume')"
                          @input="onDualVolumeInput"
                        />
                      </div>

                      <div class="dual-popover-anchor">
                        <button
                          class="dual-icon-button"
                          @click="toggleDualAudioPanel"
                          :title="$t('playback.dual.audioSource')"
                        >
                          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true">
                            <path d="M4 14v-2a8 8 0 0 1 16 0v2"/>
                            <rect x="3" y="14" width="4" height="6" rx="1.5"/>
                            <rect x="17" y="14" width="4" height="6" rx="1.5"/>
                          </svg>
                        </button>
                        <div v-if="showDualAudioPanel" class="dual-popover dual-audio-popover">
                          <button
                            class="dual-popover-option"
                            :class="{ active: dualAudioSource === 'screen' }"
                            @click="setDualAudio('screen')"
                          >
                            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true">
                              <polyline v-if="dualAudioSource === 'screen'" points="20,6 9,17 4,12"/>
                              <rect v-else x="4" y="5" width="16" height="10" rx="2"/>
                              <path v-if="dualAudioSource !== 'screen'" d="M8 19h8"/>
                              <path v-if="dualAudioSource !== 'screen'" d="M12 15v4"/>
                            </svg>
                            <span>{{ $t('playback.dual.screenAudio') }}</span>
                          </button>
                          <button
                            class="dual-popover-option"
                            :class="{ active: dualAudioSource === 'camera' }"
                            @click="setDualAudio('camera')"
                          >
                            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true">
                              <polyline v-if="dualAudioSource === 'camera'" points="20,6 9,17 4,12"/>
                              <path v-else d="M23 7l-7 5 7 5V7z"/>
                              <rect v-if="dualAudioSource !== 'camera'" x="1" y="5" width="15" height="14" rx="2"/>
                            </svg>
                            <span>{{ $t('playback.dual.cameraAudio') }}</span>
                          </button>
                          <button
                            v-if="hasMicAudio"
                            class="dual-popover-option"
                            :class="{ active: dualAudioSource === 'mic' }"
                            @click="setDualAudio('mic')"
                          >
                            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true">
                              <polyline v-if="dualAudioSource === 'mic'" points="20,6 9,17 4,12"/>
                              <template v-else>
                                <rect x="9" y="2" width="6" height="11" rx="3"/>
                                <path d="M5 10v1a7 7 0 0 0 14 0v-1"/>
                                <line x1="12" y1="18" x2="12" y2="22"/>
                              </template>
                            </svg>
                            <span>{{ $t('playback.dual.micAudio') }}</span>
                          </button>
                        </div>
                      </div>

                      <div v-if="props.mode === 'recorded'" class="dual-popover-anchor">
                        <button
                          class="dual-speed-button"
                          @click="toggleSpeedPanel"
                          :title="$t('playback.playbackSpeed')"
                        >
                          {{ currentPlaybackRate }}x
                        </button>
                        <div v-if="showSpeedPanel" class="dual-popover dual-speed-popover custom-scrollbar">
                          <button
                            v-for="rate in playbackRateOptions"
                            :key="rate"
                            class="dual-popover-option"
                            :class="{ active: Number(currentPlaybackRate) === rate }"
                            @click="setPlaybackRateFromPanel(rate)"
                          >
                            <span>{{ rate }}x</span>
                          </button>
                        </div>
                      </div>

                      <button
                        v-if="transcript.available.value"
                        class="dual-icon-button captions-button"
                        :class="{ active: transcript.captionsOn.value }"
                        :aria-pressed="transcript.captionsOn.value"
                        :title="$t('playback.dual.captions')"
                        @click="transcript.toggleCaptions()"
                      >
                        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true">
                          <rect x="2" y="5" width="20" height="14" rx="2"/>
                          <path d="M10.5 10.2a2.2 2.2 0 1 0 0 3.6"/>
                          <path d="M17 10.2a2.2 2.2 0 1 0 0 3.6"/>
                        </svg>
                      </button>

                      <button
                        class="dual-icon-button"
                        @click="toggleDualFullscreen"
                        :title="isDualFullscreen ? $t('playback.dual.exitFullscreen') : $t('playback.dual.fullscreen')"
                      >
                        <svg v-if="!isDualFullscreen" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true">
                          <path d="M8 3H5a2 2 0 0 0-2 2v3"/>
                          <path d="M16 3h3a2 2 0 0 1 2 2v3"/>
                          <path d="M8 21H5a2 2 0 0 1-2-2v-3"/>
                          <path d="M16 21h3a2 2 0 0 0 2-2v-3"/>
                        </svg>
                        <svg v-else width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true">
                          <path d="M8 3v3a2 2 0 0 1-2 2H3"/>
                          <path d="M16 3v3a2 2 0 0 0 2 2h3"/>
                          <path d="M8 21v-3a2 2 0 0 0-2-2H3"/>
                          <path d="M16 21v-3a2 2 0 0 1 2-2h3"/>
                        </svg>
                      </button>

                      <div class="dual-popover-anchor">
                        <button
                          class="dual-icon-button"
                          @click="toggleDualMorePanel"
                          :title="$t('playback.dual.moreOptions')"
                        >
                          <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                            <circle cx="12" cy="5" r="2"/>
                            <circle cx="12" cy="12" r="2"/>
                            <circle cx="12" cy="19" r="2"/>
                          </svg>
                        </button>
                        <div v-if="showDualMorePanel" class="dual-popover dual-more-popover">
                          <button class="dual-popover-option" @click="toggleDualStreamOrder">
                            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true">
                              <path d="M7 7h11l-4-4"/>
                              <path d="M17 17H6l4 4"/>
                            </svg>
                            <span>{{ $t('playback.dual.swapOrder') }}</span>
                          </button>
                          <button
                            class="dual-popover-option"
                            :class="{ active: isCinemaMode }"
                            @click="toggleCinemaFromMenu"
                          >
                            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true">
                              <rect x="2" y="5" width="20" height="14" rx="2"/>
                              <path d="M2 9h20"/>
                              <path d="M2 15h20"/>
                            </svg>
                            <span>{{ isCinemaMode ? $t('playback.exitCinemaMode') : $t('playback.cinemaMode') }}</span>
                          </button>
                        </div>
                      </div>
                    </div>
                  </div>

                  <input
                    class="dual-seek"
                    type="range"
                    min="0"
                    :max="dualDuration || 0"
                    step="0.1"
                    :value="dualCurrentTime"
                    :style="{ '--dual-progress': dualSeekProgress }"
                    :disabled="!dualCanSeek"
                    @input="onDualSeekInput"
                  />
                </div>
              </div>
            </div>
          </div>
        </div>

        <!-- Video title and metadata -->
        <div class="video-info-section" v-if="playbackData && !loading">
          <h1 class="video-info-title">{{ videoInfoTitle }}</h1>
          
          <!-- Channel Info Row (Subscribers, Pin buttons) -->
          <div class="channel-info-row">
            <div class="channel-main">
              <!-- Circular Avatar -->
              <div class="instructor-avatar" :style="{ backgroundColor: getAvatarBg(course?.instructor || course?.title || 'Course') }">
                {{ getInitials(course?.instructor || courseDisplayTitle(course) || 'CS') }}
              </div>
              <div class="channel-text">
                <span class="instructor-name">{{ course?.instructor }}</span>
                <span class="course-name">{{ courseDisplayTitle(course) }}</span>
              </div>
              
              <!-- Subscribe style Pin button (recorded only) -->
              <button
                v-if="props.mode === 'recorded'"
                @click="toggleSubscribe"
                class="btn subscribe-pill"
                :class="{ 'subscribed': subscribed }"
                :title="subscribed ? $t('sessions.unsubscribe') : $t('sessions.subscribe')"
              >
                <svg width="16" height="16" viewBox="0 0 24 24" :fill="subscribed ? 'currentColor' : 'none'" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                  <path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9"/>
                  <path d="M13.73 21a2 2 0 0 1-3.46 0"/>
                </svg>
                <span>{{ subscribed ? $t('navigation.pinned') : $t('sessions.subscribe') }}</span>
              </button>
            </div>

             <!-- Action Pills -->
            <div class="action-pills">
              <!-- Select Stream Pill -->
              <div v-if="playbackData && Object.keys(playbackData.streams).length > 1" class="action-pill-select-wrapper">
                <select
                  :value="selectedStream"
                  class="action-pill-select"
                  @change="onStreamChange"
                >
                  <option v-if="hasDualStreams" :value="DUAL_STREAM_KEY">
                    {{ $t('playback.bothStreams') }}
                  </option>
                  <option v-for="(stream, key) in playbackData.streams" :key="key" :value="key">
                    {{ stream.type === 'camera' ? $t('playback.streamCamera') : stream.type === 'screen' ? $t('playback.streamScreen') : stream.name }}
                  </option>
                </select>
              </div>

              <button
                v-if="props.mode === 'live'"
                @click="copyStreamUrl"
                class="btn action-pill-btn"
                :disabled="!canCopyStreamUrl"
                :title="isDualStreamSelected ? $t('playback.selectOneStreamToCopy') : streamUrlCopied ? $t('playback.urlCopied') : $t('playback.copyStreamUrl')"
              >
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                  <path d="M4 12v8a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-8"/>
                  <polyline points="16 6 12 2 8 6"/>
                  <line x1="12" y1="2" x2="12" y2="15"/>
                </svg>
                <span>{{ streamUrlCopied ? $t('playback.urlCopied') : $t('playback.copyStreamUrl') }}</span>
              </button>

              <button @click="refreshPage" class="btn action-pill-btn" :title="$t('playback.refresh')">
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                  <path d="M21.5 2v6h-6M21.34 15.57a10 10 0 1 1-.57-8.38l5.67-5.67"/>
                </svg>
                <span>{{ $t('playback.refresh') }}</span>
              </button>
            </div>
          </div>

          <!-- YouTube style expandable Description Box -->
          <div class="description-box" :class="{ 'expanded': descriptionExpanded }" @click="!descriptionExpanded && (descriptionExpanded = true)">
            <div class="description-header">
              <span class="description-stats" v-if="session?.started_at">
                {{ formatDate(session.started_at) }}
              </span>
              <span class="description-stats" v-else-if="course?.time">
                {{ academicTermLabel(course.school_year, course.semester, course.time) }}
              </span>
              <span class="description-stats" v-if="session?.duration">
                · {{ formatDuration(session.duration) }}
              </span>
            </div>
            
            <div class="description-details-content">
              <!-- Render details inside description box -->
              <p v-if="course?.college_name"><strong>{{ $t('sessions.college') }}:</strong> {{ course.college_name }}</p>
              <p v-if="course?.classrooms && course.classrooms.length > 0">
                <strong>{{ $t('sessions.classrooms') }}:</strong> {{ course.classrooms.map(c => c.name).join(', ') }}
              </p>
              <p v-if="course?.professors && course.professors.length > 0">
                <strong>{{ $t('playback.professors') }}:</strong> {{ course.professors.join(', ') }}
              </p>
              <p v-if="course?.participant_count !== undefined">
                <strong>{{ $t('sessions.participants') }}:</strong> {{ course.participant_count }}
              </p>
              <p v-if="currentStreamData || isDualStreamSelected">
                <strong>{{ $t('playback.currentStream') }}:</strong> 
                <span v-if="isDualStreamSelected">{{ $t('playback.bothStreams') }}</span>
                <span v-else-if="currentStreamData">
                  {{ currentStreamData.type === 'camera' ? $t('playback.streamCamera') : currentStreamData.type === 'screen' ? $t('playback.streamScreen') : currentStreamData.name }}
                </span>
              </p>
            </div>

            <!-- Show more / less trigger -->
            <button class="description-toggle-btn" @click.stop="descriptionExpanded = !descriptionExpanded">
              {{ descriptionExpanded ? $t('playback.showLess') : $t('playback.showMore') }}
            </button>
          </div>
        </div>

        <!-- Slides panel. Recorded always shows it, so Server Slides are there
             even on camera-only; live stays screen/dual. -->
        <SlideExtractionPanel
          v-if="playbackData && !loading && !error && (canExtract || props.mode === 'recorded')"
          :enabled="slideExtraction.isSlideExtractionEnabled.value"
          :status="slideExtraction.slideExtractionStatus.value"
          :slides="slideExtraction.extractedSlides.value"
          :post-status="extractionPostStatus"
          :is-post-processing="slideExtraction.isPostProcessing.value"
          :capture-not-supported="slideExtraction.captureNotSupported.value"
          :extract-disabled="!canExtract"
          :server-state="serverSlides.state.value"
          :server-slides="serverSlides.gallerySlides.value"
          :server-post-status="serverFolder ? postProcessingStatus[serverFolder] ?? null : null"
          :server-save-state="serverFolder ? serverSlideSaveState[serverFolder] ?? 'idle' : 'idle'"
          @toggle="onExtractionToggle"
          @post-process="slideExtraction.executePostProcessing()"
          @retry-server="serverSlides.reload()"
          @save-server="saveServerSlides"
          :transcript-available="transcript.available.value"
          :transcript-state="transcript.state.value"
          :transcript-sync="transcript.sync.value"
          :transcript-progress="transcript.progress.value"
          :transcript-line-count="transcript.lines.value.length"
          @sign-in-yanhe2="signInYanhe2"
          :can-follow-transcript="transcriptHeld && transcript.currentIndex.value >= 0"
          @view-transcript="transcript.request()"
          @follow-playback="transcriptHeld = false"
          @play-server-slide="playServerSlide"
        >
          <template #transcript>
            <TranscriptPanel
              v-model:held="transcriptHeld"
              :lines="transcript.lines.value"
              :current-index="transcript.currentIndex.value"
              :delay="transcript.delay.value"
              :adjustable="transcript.adjustable.value"
              :sync-failed="transcript.sync.value === 'failed'"
              :format-time="formatTranscriptTime"
              @set-delay="transcript.setManualDelay"
              @play="playFrom"
              @retry="transcript.retrySync()"
            />
          </template>
        </SlideExtractionPanel>

        <SlideChapterSheet
          v-if="chaptersAsSheet && chapterSheetOpen && serverSlides.hasChapters.value"
          :chapters="serverSlides.chapters.value"
          :active-chapter-id="serverSlides.activeChapterId.value"
          @seek="seekToChapter"
          @close="chapterSheetOpen = false"
        />
      </div>

      <!-- Recorded sessions sidebar (hidden in cinema mode) -->
      <div
        class="playback-sidebar-playlist"
        v-if="!isCinemaMode && props.mode === 'recorded'"
        :style="sidebarStyle"
      >
        <div
          v-if="!isStackedLayout"
          class="playback-resize"
          :class="{ 'is-dragging': resizing }"
          role="separator"
          aria-orientation="vertical"
          :aria-valuenow="appliedSidebarWidth"
          :aria-valuemin="SIDEBAR_MIN"
          :aria-valuemax="sidebarMaxWidth"
          :title="$t('playback.resizeSidebar')"
          @pointerdown="onResizeStart"
        />
        <div class="playlist-header">
          <h3 class="playlist-title">{{ courseDisplayTitle(course) }}</h3>
          <span v-if="siblingSessions.length > 0" class="playlist-subtitle">{{ $t('playback.sessionsCount', { count: siblingSessions.length }) }}</span>
        </div>

        <div v-if="isLoadingSiblings" class="playlist-loading">
          <div class="spinner spinner--sm"></div>
        </div>

        <p v-else-if="siblingSessions.length === 0" class="playlist-empty">{{ $t('playback.otherSessionsUnavailable') }}</p>

        <div v-else class="playlist-items custom-scrollbar">
          <div
            v-for="(sib, idx) in siblingSessions"
            :key="sib.session_id"
            class="playlist-item-row"
            :class="{ 'active-playing': sib.session_id === session?.session_id }"
            @click="playSession(sib)"
          >
            <span class="row-index">
              <span v-if="sib.session_id === session?.session_id">▶</span>
              <span v-else>{{ idx + 1 }}</span>
            </span>
            <div class="row-thumb">
              <img :src="resolveCourseCover(course?.imageUrl)" class="row-thumb-img" alt="" />
              <span class="row-duration" v-if="sib.duration">{{ formatDurationBadge(sib.duration) }}</span>
            </div>
            <div class="row-info">
              <h4 class="row-title" :title="sib.title">{{ sib.title }}</h4>
              <span class="row-date">{{ formatDateShort(sib.started_at) }}</span>
            </div>
          </div>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { ref, computed, onMounted, onUnmounted, watch, nextTick, toRef } from 'vue'
import { onBeforeRouteLeave, onBeforeRouteUpdate } from 'vue-router'
import { useI18n } from 'vue-i18n'
import { DUAL_STREAM_KEY, useVideoPlayer, type DualAudioSource } from '../../composables/video/useVideoPlayer'
import { useControlsVisibility } from '../../composables/video/useControlsVisibility'
import { streamFallbackMessageKey } from '../../composables/video/streamFallback'
import { useSlideExtraction } from '../../composables/video/useSlideExtraction'
import { postProcessingStatus } from '../../lib/postProcessing/runner'
import { dialogStore } from '../../stores/dialogStore'
import { playbackStore } from '../../stores/playbackStore'
import { router } from '../../router'
import { stashCourse, stashSession } from '../../stores/courseTransfer'
import SingleStreamControls from './SingleStreamControls.vue'
import SlideExtractionPanel from './SlideExtractionPanel.vue'
import TranscriptPanel from './TranscriptPanel.vue'
import { chapterSeekTarget } from '../../lib/slideChapters'
import { useTranscript } from '../../composables/video/useTranscript'
import SlideChapterStrip from './SlideChapterStrip.vue'
import SlideChapterSheet from './SlideChapterSheet.vue'
import SlideChapterTrigger from './SlideChapterTrigger.vue'
import { useServerSlides } from '../../composables/video/useServerSlides'
import {
  checkSavedServerSlides,
  saveAndPostProcessServerSlides,
  serverSlideSaveState,
  stopServerSlideSave,
} from '../../composables/video/serverSlideSaving'
import FeedbackModal from '../FeedbackModal.vue'
import { togglePlayerFullscreen } from '../../lib/fullscreen'
import { runtimeConfigStore } from '../../stores/runtimeConfigStore'
import type { Course } from '../../composables/useCourseList'
import { courseTermKey, getCourseInfo, type SessionData } from '../../lib/api'
import { authStore } from '../../stores/authStore'
import { isSubscribed, toggleSubscribedCourse } from '../../composables/subscribedCourses'
import { resolveCourseCover, getAvatarBg, getInitials } from '../../composables/courseCover'
import { courseDisplayTitle, academicTermLabel } from '../../i18n/displayNames'

const props = defineProps<{
  course: Course | null
  session?: SessionData | null
  mode: 'live' | 'recorded'
}>()

const { t } = useI18n()

// Local UI state

const isPictureInPicture = ref(false)
const isCinemaMode = playbackStore.cinema

const dualVideoContainer = ref<HTMLElement | null>(null)
const isDualOrderSwapped = ref(false)
const isDualFullscreen = ref(false)
const singleVideoContainer = ref<HTMLElement | null>(null)
const isSingleFullscreen = ref(false)
const singleCurrentTime = ref(0)
const singleDuration = ref(0)
const singleVolume = ref(1)
const lastNonZeroVolume = ref(1)
const showSpeedPanel = ref(false)
const showDualAudioPanel = ref(false)
const showDualMorePanel = ref(false)
const streamUrlCopied = ref(false)

// Expandable description box state
const descriptionExpanded = ref(false)

// Sibling sessions sidebar state
const siblingSessions = ref<SessionData[]>([])
const isLoadingSiblings = ref(false)

// Drag the desktop sidebar handle to grow the sessions column up to a
// 50/50 split with the player. Persisted across reloads.
const SIDEBAR_DEFAULT = 400 // matches the previous 25rem fixed width
const SIDEBAR_MIN = 280
const SIDEBAR_STORAGE_KEY = 'autoslides.playback.sidebarWidth'
const STACK_BREAKPOINT = 1120
// Matches the app shell's own mobile breakpoint (App.vue / Header.vue).
const MOBILE_BREAKPOINT = 768

const playbackWrapper = ref<HTMLElement | null>(null)
const isStackedLayout = ref(false)
const isNarrowLayout = ref(false)
const resizing = ref(false)
const layoutTick = ref(0)

function readStoredSidebarWidth(): number {
  try {
    const raw = localStorage.getItem(SIDEBAR_STORAGE_KEY)
    const n = raw == null ? NaN : Number(raw)
    if (Number.isFinite(n)) return Math.max(SIDEBAR_MIN, Math.round(n))
  } catch {
    // private mode / blocked storage
  }
  return SIDEBAR_DEFAULT
}

const preferredSidebarWidthPx = ref(readStoredSidebarWidth())

function measureSidebarMaxWidth(): number {
  const el = playbackWrapper.value
  if (!el) return SIDEBAR_DEFAULT
  const style = getComputedStyle(el)
  const padL = parseFloat(style.paddingLeft) || 0
  const padR = parseFloat(style.paddingRight) || 0
  const gap = parseFloat(style.columnGap || style.gap) || 24
  const inner = el.clientWidth - padL - padR
  return Math.max(SIDEBAR_MIN, Math.floor((inner - gap) / 2))
}

function clampSidebarWidth(px: number): number {
  return Math.min(measureSidebarMaxWidth(), Math.max(SIDEBAR_MIN, Math.round(px)))
}

function persistSidebarWidth(px: number): void {
  try {
    localStorage.setItem(SIDEBAR_STORAGE_KEY, String(px))
  } catch {
    // ignore
  }
}

const sidebarMaxWidth = computed(() => {
  void layoutTick.value
  return measureSidebarMaxWidth()
})

const appliedSidebarWidth = computed(() => {
  void layoutTick.value
  return clampSidebarWidth(preferredSidebarWidthPx.value)
})

const sidebarStyle = computed(() => {
  if (isStackedLayout.value) return undefined
  return { width: `${appliedSidebarWidth.value}px` }
})

function onWindowResize(): void {
  isStackedLayout.value = window.innerWidth <= STACK_BREAKPOINT
  isNarrowLayout.value = window.innerWidth <= MOBILE_BREAKPOINT
  layoutTick.value += 1
}

let wrapperObserver: ResizeObserver | null = null

function onResizeStart(e: PointerEvent): void {
  if (isStackedLayout.value || e.button !== 0) return
  e.preventDefault()
  resizing.value = true
  const startX = e.clientX
  const startW = appliedSidebarWidth.value
  const target = e.currentTarget as HTMLElement
  target.setPointerCapture?.(e.pointerId)
  const prevCursor = document.body.style.cursor
  const prevUserSelect = document.body.style.userSelect
  document.body.style.cursor = 'col-resize'
  document.body.style.userSelect = 'none'

  const onMove = (ev: PointerEvent) => {
    // Dragging the left edge of the sidebar leftward makes it wider.
    preferredSidebarWidthPx.value = clampSidebarWidth(startW + (startX - ev.clientX))
  }
  const onUp = (ev: PointerEvent) => {
    resizing.value = false
    persistSidebarWidth(preferredSidebarWidthPx.value)
    target.releasePointerCapture?.(ev.pointerId)
    document.body.style.cursor = prevCursor
    document.body.style.userSelect = prevUserSelect
    window.removeEventListener('pointermove', onMove)
    window.removeEventListener('pointerup', onUp)
    window.removeEventListener('pointercancel', onUp)
  }
  window.addEventListener('pointermove', onMove)
  window.addEventListener('pointerup', onUp)
  window.addEventListener('pointercancel', onUp)
}

const playbackRateOptions = [1, 1.25, 1.5, 2]

const courseRef = toRef(props, 'course')
const sessionRef = computed(() => props.session ?? null)

// "Course · session" under the player — recorded uses session.title, live uses
// section_group_title (the same session source as extraction folder names). The
// course half is the *display* title, so it may be English while the folder key
// stays Chinese; this string is rendered only, never written anywhere.
const videoInfoTitle = computed(() => {
  const courseTitle = courseDisplayTitle(props.course).trim()
  const sessionTitle =
    (props.session?.title ||
      (props.mode === 'live' ? props.course?.session?.section_group_title : undefined) ||
      ''
    ).trim()
  if (courseTitle && sessionTitle) return `${courseTitle} · ${sessionTitle}`
  return courseTitle || sessionTitle || ''
})

const videoPlayerComposable = useVideoPlayer({
  mode: props.mode,
  course: courseRef,
  session: sessionRef,
})

const videoPlayer = videoPlayerComposable.videoPlayer
const cameraVideoPlayer = videoPlayerComposable.cameraVideoPlayer
const screenVideoPlayer = videoPlayerComposable.screenVideoPlayer
const micAudioPlayer = videoPlayerComposable.micAudioPlayer
void cameraVideoPlayer
void screenVideoPlayer

const {
  loading,
  error,
  errorKind,
  playbackData,
  selectedStream,
  isPlaying,
  isVideoLoading,
  currentPlaybackRate,
  isRetrying,
  retryMessage,
  shouldVideoMute,
  isDualStreamSelected,
  hasDualStreams,
  currentStreamData,
  dualAudioSource,
  dualVolume,
  dualCurrentTime,
  dualDuration,
  dualCanSeek,
  hasMicAudio,
  singleAudioSource,
  visibleEmptyStreamTypes,
} = videoPlayerComposable

// Yanhekt served a stream with no video. Nothing errors, so say so plainly
// instead of leaving the player looking stuck.
const emptyStreamNotice = computed(() => {
  const types = visibleEmptyStreamTypes.value
  if (types.length === 0) return ''
  const names = types.map(type => t(type === 'screen' ? 'playback.streamScreen' : 'playback.streamCamera'))
  return t('playback.emptyStream', { stream: names.join(', ') })
})

const fallbackMessage = computed(() => {
  const notice = videoPlayerComposable.fallbackNotice.value
  if (!notice) return ''
  const label = (type: string) => t(type === 'screen' ? 'playback.streamScreen' : 'playback.streamCamera')
  return t(streamFallbackMessageKey(notice.reason), { from: label(notice.from), to: label(notice.to) })
})

// Relay failure details, shown when the player classifies an error as the
// public relay refusing this network (see useVideoPlayer's errorKind).
const showRelayFeedback = ref(false)
const relayOrigin = computed(() => runtimeConfigStore.config.value.relay.origin ?? '')
const relayHost = computed(() => {
  try {
    return new URL(relayOrigin.value).host
  } catch {
    return relayOrigin.value
  }
})
// Only name the network when we know it and it is not one the relay admits.
const relayAsn = computed(() => {
  const network = runtimeConfigStore.config.value.network
  return !network.onAllowlist && typeof network.asn === 'number' ? network.asn : null
})

const {
  switchStream,
  changePlaybackRate,
  onVideoError,
  onCanPlay,
  onEnded,
  preventUnmute,
  toggleDualPlayback,
  seekDualStreams,
  setDualAudioSource,
  setDualVolume,
  applyDualAudioState,
  setSingleAudioSource,
  applySingleAudioState,
  onDualTimeUpdate: applyDualTimeUpdate,
  onDualPlayStateChanged,
  onDualEnded,
  preventDualUnmute,
} = videoPlayerComposable

const cameraPanelOrder = computed(() => (isDualOrderSwapped.value ? 2 : 1))
const screenPanelOrder = computed(() => (isDualOrderSwapped.value ? 1 : 2))

const dualSeekProgress = computed(() => {
  if (!dualCanSeek.value || dualDuration.value <= 0) return '0%'
  const progress = (dualCurrentTime.value / dualDuration.value) * 100
  return `${Math.min(100, Math.max(0, progress))}%`
})
const singleCanSeek = computed(() => Number.isFinite(singleDuration.value) && singleDuration.value > 0)
const singleSeekProgress = computed(() => {
  if (!singleCanSeek.value) return '0%'
  const progress = (singleCurrentTime.value / singleDuration.value) * 100
  return `${Math.min(100, Math.max(0, progress))}%`
})
const singleEffectiveVolume = computed(() => (shouldVideoMute.value ? 0 : singleVolume.value))
const singleVolumeProgress = computed(() => `${Math.min(100, Math.max(0, singleEffectiveVolume.value * 100))}%`)
const singleIsMuted = computed(() => singleEffectiveVolume.value <= 0)
const dualEffectiveVolume = computed(() => (shouldVideoMute.value ? 0 : dualVolume.value))
const dualVolumeProgress = computed(() => `${Math.min(100, Math.max(0, dualEffectiveVolume.value * 100))}%`)
const dualIsMuted = computed(() => dualEffectiveVolume.value <= 0)

const lastPlaybackPosition = computed(() => videoPlayerComposable.lastPlaybackPosition)

// Slide extraction (always watch-mode on the web). The provider targets the
// screen (vga) element in dual view, the single player otherwise; it's read
// live on every capture tick.
const slideExtraction = useSlideExtraction({
  mode: props.mode,
  course: courseRef,
  session: sessionRef,
  currentPlaybackRate,
})
slideExtraction.videoElementProvider.value = () =>
  isDualStreamSelected.value ? screenVideoPlayer.value : videoPlayer.value

const overlayCurrentTime = computed(() =>
  isDualStreamSelected.value ? dualCurrentTime.value : singleCurrentTime.value,
)
// Server slides: what Yanhe 2.0 detected on this lecture, for the panel's
// Server Slides view and the chapters in the player.
const serverSlides = useServerSlides({
  enabled: () => props.mode === 'recorded',
  course: courseRef,
  session: sessionRef,
  currentTime: overlayCurrentTime,
})
// Server transcript and captions: the same Yanhe 2.0 session, downloaded and
// timed only once asked for.
const transcript = useTranscript({
  lecture: () => serverSlides.lecture.value,
  micUrl: () => playbackData.value?.audioUrl ?? null,
  playlistUrl: () => {
    const streams = Object.values(playbackData.value?.streams ?? {})
    return (streams.find((stream) => stream.type === 'screen') ?? streams[0])?.url ?? null
  },
  currentTime: overlayCurrentTime,
})
// The transcript list was scrolled by hand and is not following.
const transcriptHeld = ref(false)
// What is drawn over the video: the spoken line, or what is being waited for.
const captionText = computed(() => {
  if (!transcript.captionsOn.value) return ''
  if (transcript.state.value === 'downloading') return t('playback.transcript.downloading')
  if (transcript.state.value === 'empty') return t('playback.transcript.empty')
  if (transcript.state.value === 'failed') return t('playback.transcript.failed')
  if (transcript.sync.value === 'measuring') {
    return t('playback.transcript.syncing', { percent: Math.round(transcript.progress.value * 100) })
  }
  return transcript.caption.value
})
function formatTranscriptTime(seconds: number): string {
  return formatPlaybackTime(Math.floor(seconds))
}
// Saved server slides go to the folder extraction of this lecture writes.
const serverFolder = computed(() =>
  props.mode === 'recorded' && serverSlides.state.value === 'ready' ? slideExtraction.recordedLecture().folder : null,
)
watch(serverFolder, (folder) => {
  if (folder) void checkSavedServerSlides(folder)
})
// The login page sees someone is signed in and only adds Yanhe 2.0, then
// comes back here (the leave guard still asks if extraction runs).
function signInYanhe2(): void {
  void router.push({ name: 'login', query: { redirect: router.currentRoute.value.fullPath } })
}
function saveServerSlides(): void {
  const lecture = slideExtraction.recordedLecture()
  void saveAndPostProcessServerSlides({
    folder: lecture.folder,
    urls: serverSlides.slides.value.map((slide) => slide.url),
    source: lecture.source,
    onReplaced: () => slideExtraction.forgetSlidesOf(lecture.folder),
    addCourseNumber: () => slideExtraction.addCourseNumber(lecture.folder, lecture.courseId),
  })
}
const slidesStripOpen = ref(true)
const isSeekBuffering = ref(false)
watch(
  () => serverSlides.hasChapters.value,
  (available) => {
    if (available) slidesStripOpen.value = true
  },
)

// A phone's player panel is ~220px tall, which leaves the in-player strip's
// cards barely taller than the seek bar. Under the mobile breakpoint the same
// chapters open as a full-width sheet instead — except in fullscreen, which is
// landscape and wide, where the strip is the better fit and a body-level sheet
// would not paint over the fullscreen element anyway.
const chaptersAsSheet = computed(
  () => isNarrowLayout.value && !isSingleFullscreen.value && !isDualFullscreen.value,
)
// Unlike the strip, the sheet is modal, so it only ever opens on a tap.
const chapterSheetOpen = ref(false)
const chaptersOpen = computed(() =>
  chaptersAsSheet.value ? chapterSheetOpen.value : slidesStripOpen.value,
)
const toggleChapters = () => {
  if (chaptersAsSheet.value) chapterSheetOpen.value = !chapterSheetOpen.value
  else slidesStripOpen.value = !slidesStripOpen.value
}
watch(chaptersAsSheet, (asSheet) => {
  if (!asSheet) chapterSheetOpen.value = false
})
watch(
  () => serverSlides.hasPendingSeek.value,
  (pending) => {
    if (!pending) isSeekBuffering.value = false
  },
)

function onDualClockUpdate(): void {
  const master = screenVideoPlayer.value ?? cameraVideoPlayer.value
  if (master) {
    serverSlides.noteMediaTime(master.currentTime)
    if (serverSlides.hasPendingSeek.value) return
  }
  applyDualTimeUpdate()
}
// Extraction is possible when the capture source shows the screen stream.
const canExtract = computed(
  () => isDualStreamSelected.value || currentStreamData.value?.type === 'screen',
)

const extractionPostStatus = computed(() => {
  const folder = slideExtraction.currentFolder.value
  return folder ? postProcessingStatus[folder] ?? null : null
})

const onExtractionToggle = (checked: boolean) => {
  slideExtraction.isSlideExtractionEnabled.value = checked
  void slideExtraction.toggleSlideExtraction()
}

// Switching to a camera-only view mid-extraction force-stops it (desktop parity).
watch(canExtract, (can) => {
  if (!can) {
    slideExtraction.forceStopSlideExtraction()
  }
})

// Leaving this page mid-extraction (sidebar nav, browser back, the player's
// back button, a sibling-session switch) unmounts it and kills the run —
// confirm first. beforeunload covers reload/tab-close the same way.
//
// Post-process and Save of server slides blocks the same way, with the same
// prompt, from the click until its post-processing ends (owner, 2026-11-29).
// Leave stops a save that has not written yet; post-processing that already
// started finishes in the background, as it does after extraction.
const serverSaveBusy = computed(() => {
  const folder = serverFolder.value
  if (!folder) return false
  const state = serverSlideSaveState[folder]
  return state === 'saving' || (state === 'saved' && postProcessingStatus[folder]?.state === 'running')
})
const extractionActive = computed(
  () =>
    slideExtraction.isSlideExtractionEnabled.value ||
    slideExtraction.slideExtractionStatus.value.isRunning ||
    serverSaveBusy.value,
)
let leavePrompt: Promise<boolean> | null = null
async function confirmLeaveExtraction(): Promise<boolean> {
  if (!extractionActive.value) return true
  if (leavePrompt) return leavePrompt
  const folder = serverFolder.value
  leavePrompt = dialogStore
    .confirm({
      title: t('playback.slideExtraction'),
      message: t('playback.confirmLeaveExtraction'),
      confirmText: t('playback.leave'),
      danger: true,
    })
    .then((leave) => {
      if (leave && folder) stopServerSlideSave(folder)
      return leave
    })
    .finally(() => {
      leavePrompt = null
    })
  return leavePrompt
}

onBeforeRouteLeave(() => confirmLeaveExtraction())
onBeforeRouteUpdate((to, from) => {
  if (to.params.sessionId === from.params.sessionId) return true
  return confirmLeaveExtraction()
})

const onBeforeUnload = (event: BeforeUnloadEvent) => {
  if (extractionActive.value) {
    event.preventDefault()
    event.returnValue = ''
  }
}

// Pinned / Subscription state
const subscribed = computed(() => !!props.course?.id && isSubscribed(props.course.id))
const toggleSubscribe = () => {
  if (!props.course) return
  toggleSubscribedCourse(props.course)
}

// Methods
const refreshPage = () => {
  videoPlayerComposable.error.value = null
  videoPlayerComposable.resetErrorCounters()
  videoPlayerComposable.loadVideoStreams()
}

const onStreamChange = (event: Event) => {
  const value = (event.target as HTMLSelectElement).value
  selectedStream.value = value
  switchStream()
}

const playSession = (targetSession: SessionData) => {
  if (!props.course) return
  // The player route is keyed by fullPath, so this remounts the whole page —
  // same teardown/reload as the old in-place playbackStore mutation.
  stashCourse(props.course)
  stashSession(props.course.id, targetSession)
  void router.push({
    name: 'player-recorded',
    params: { courseId: props.course.id, sessionId: targetSession.session_id },
  })
}

// Sibling fetching. Only the playlist needs the course's session list; playback
// never waits on it. The list is empty for a course this account cannot list
// (or on failure), and the playlist then says so instead of showing nothing.
const loadSiblingSessions = async () => {
  if (props.mode !== 'recorded' || !props.course?.id) return
  const token = authStore.token.value
  if (!token) return
  isLoadingSiblings.value = true
  try {
    const response = await getCourseInfo(props.course.id, token, courseTermKey(props.course))
    siblingSessions.value = response.videos || []
  } catch (err) {
    console.error('Failed to load sibling sessions in playback watch page:', err)
  } finally {
    isLoadingSiblings.value = false
  }
}

// Live stream URL copy
const canCopyStreamUrl = computed(
  () => props.mode === 'live' && !isDualStreamSelected.value && !!currentStreamData.value?.original_url,
)
const copyStreamUrl = async () => {
  const url = currentStreamData.value?.original_url
  if (!url) return
  try {
    await navigator.clipboard.writeText(url)
    streamUrlCopied.value = true
    setTimeout(() => {
      streamUrlCopied.value = false
    }, 2000)
  } catch (err) {
    console.error('Failed to copy stream URL:', err)
  }
}

// Picture in Picture
const togglePictureInPicture = async () => {
  const video = videoPlayer.value
  if (!video) return

  try {
    if (document.pictureInPictureElement === video) {
      await document.exitPictureInPicture()
    } else {
      await video.requestPictureInPicture()
    }
  } catch (err) {
    console.error('Error toggling Picture in Picture:', err)
  }
}

const onEnterPictureInPicture = () => {
  isPictureInPicture.value = true
}

const onLeavePictureInPicture = () => {
  isPictureInPicture.value = false
}

// Cinema mode
const toggleCinemaMode = () => {
  isCinemaMode.value = !isCinemaMode.value
}

// Dual controls
const setDualAudio = (source: DualAudioSource) => {
  setDualAudioSource(source)
  showDualAudioPanel.value = false
}

const lastNonZeroDualVolume = ref(1)
const onDualVolumeInput = (event: Event) => {
  const value = Number((event.target as HTMLInputElement).value)
  if (value > 0) lastNonZeroDualVolume.value = value
  setDualVolume(value)
}
const toggleDualMute = () => {
  if (dualVolume.value > 0) {
    setDualVolume(0)
  } else {
    setDualVolume(lastNonZeroDualVolume.value || 1)
  }
}

const onDualSeekInput = (event: Event) => {
  serverSlides.clearSeekPin()
  isSeekBuffering.value = false
  const target = event.target as HTMLInputElement
  seekDualStreams(Number(target.value))
}

const toggleDualStreamOrder = () => {
  isDualOrderSwapped.value = !isDualOrderSwapped.value
  showDualMorePanel.value = false
}

const toggleCinemaFromMenu = () => {
  toggleCinemaMode()
  showDualMorePanel.value = false
}

const togglePipFromMenu = () => {
  void togglePictureInPicture()
  showDualMorePanel.value = false
}

const toggleDualAudioPanel = () => {
  showDualAudioPanel.value = !showDualAudioPanel.value
  if (showDualAudioPanel.value) {
    showDualMorePanel.value = false
    showSpeedPanel.value = false
  }
}

const toggleDualMorePanel = () => {
  showDualMorePanel.value = !showDualMorePanel.value
  if (showDualMorePanel.value) {
    showDualAudioPanel.value = false
    showSpeedPanel.value = false
  }
}

const toggleDualFullscreen = async () => {
  const container = dualVideoContainer.value
  if (!container) return

  try {
    // iPhone has no element fullscreen, so the fallback can only take one of
    // the two streams into the system player — the screen recording is the
    // one worth filling a phone with.
    await togglePlayerFullscreen(container, screenVideoPlayer.value ?? cameraVideoPlayer.value)
  } catch (err) {
    console.error('Error toggling dual fullscreen:', err)
  }
}

// Single-stream control-bar actions
const toggleSinglePlayback = () => {
  const video = videoPlayer.value
  if (!video) return
  if (video.paused) {
    video.play().catch(() => {})
    const micAudio = micAudioPlayer.value
    if (
      singleAudioSource.value === 'mic' &&
      !isVideoLoading.value &&
      video.readyState >= 2 &&
      micAudio
    ) {
      try { micAudio.currentTime = video.currentTime } catch { /* Ignore */ }
      micAudio.play().catch(() => {})
    }
  } else {
    video.pause()
    micAudioPlayer.value?.pause()
  }
}

const seekSingle = (time: number) => {
  const video = videoPlayer.value
  if (!video || !Number.isFinite(video.duration)) return
  const bounded = Math.min(Math.max(time, 0), video.duration)
  video.currentTime = bounded
  if (singleAudioSource.value === 'mic' && micAudioPlayer.value) {
    micAudioPlayer.value.currentTime = bounded
  }
}

const seekToChapter = (time: number) => {
  serverSlides.pinSeek(time)
  isSeekBuffering.value = true
  if (isDualStreamSelected.value) {
    seekDualStreams(time)
    return
  }
  const duration = singleDuration.value
  singleCurrentTime.value = Number.isFinite(duration) && duration > 0
    ? Math.min(Math.max(time, 0), duration)
    : Math.max(0, time)
  seekSingle(time)
}

// A transcript row's play button: there, and playing.
const playFrom = (time: number) => {
  seekToChapter(time)
  if (isPlaying.value) return
  if (isDualStreamSelected.value) void toggleDualPlayback()
  else toggleSinglePlayback()
}

// A server slide's play button. The gallery and the chapters list the same slides.
const playServerSlide = (index: number) => {
  const chapter = serverSlides.chapters.value[index]
  if (chapter) playFrom(chapterSeekTarget(chapter))
}

const onSingleSeekInput = (next: number) => {
  serverSlides.clearSeekPin()
  isSeekBuffering.value = false
  singleCurrentTime.value = next
  seekSingle(next)
}

const toggleSingleFullscreen = async () => {
  const container = singleVideoContainer.value
  if (!container) return

  try {
    await togglePlayerFullscreen(container, videoPlayer.value)
  } catch (err) {
    console.error('Error toggling single fullscreen:', err)
  }
}

const applySingleVolume = (value: number) => {
  const clamped = Math.min(1, Math.max(0, value))
  singleVolume.value = clamped
  if (clamped > 0) lastNonZeroVolume.value = clamped
  // Routing between the video's own track and the mic element belongs to the
  // player composable; this only owns the slider's value.
  applySingleAudioState(clamped)
}

const setSingleAudio = (source: 'video' | 'mic') => {
  setSingleAudioSource(source)
  applySingleAudioState(singleVolume.value)
  showDualAudioPanel.value = false
}

const toggleSingleMute = () => {
  if (singleVolume.value > 0) {
    applySingleVolume(0)
  } else {
    applySingleVolume(lastNonZeroVolume.value || 1)
  }
}

const toggleSpeedPanel = () => {
  showSpeedPanel.value = !showSpeedPanel.value
  if (showSpeedPanel.value) {
    showDualAudioPanel.value = false
    showDualMorePanel.value = false
  }
}

const setPlaybackRateFromPanel = (rate: number) => {
  currentPlaybackRate.value = rate
  changePlaybackRate()
  showSpeedPanel.value = false
  // Keep the extraction check interval in step with the playback rate.
  if (slideExtraction.isSlideExtractionEnabled.value) {
    slideExtraction.slideExtractorInstance.value?.setPlaybackRate(rate)
  }
}

// Auto-hide the control overlay
const { controlsVisible, pointerOverControls, showControls, onPlayerPointerLeave } =
  useControlsVisibility({
    isPlaying,
    persistSources: [showSpeedPanel, showDualAudioPanel, showDualMorePanel],
  })

// Utility functions
const formatDate = (dateString: string): string => {
  try {
    return new Date(dateString).toLocaleString()
  } catch {
    return dateString
  }
}

const formatDateShort = (dateString: string): string => {
  try {
    const d = new Date(dateString)
    return `${d.getMonth() + 1}/${d.getDate()} ${d.getHours().toString().padStart(2, '0')}:${d.getMinutes().toString().padStart(2, '0')}`
  } catch {
    return dateString
  }
}

const formatDuration = (duration: string | number): string => {
  const seconds = typeof duration === 'string' ? parseInt(duration) : duration
  if (isNaN(seconds)) return duration.toString()
  const hours = Math.floor(seconds / 3600)
  const minutes = Math.floor((seconds % 3600) / 60)
  const secs = seconds % 60
  if (hours > 0) {
    return `${hours}h ${minutes}m ${secs}s`
  }
  return `${minutes}m ${secs}s`
}

const formatPlaybackTime = (duration: string | number): string => {
  const totalSeconds = Math.max(0, Math.floor(typeof duration === 'string' ? parseInt(duration) : duration))
  if (isNaN(totalSeconds)) return '0:00'
  const hours = Math.floor(totalSeconds / 3600)
  const minutes = Math.floor((totalSeconds % 3600) / 60)
  const seconds = totalSeconds % 60
  if (hours > 0) {
    return `${hours}:${minutes.toString().padStart(2, '0')}:${seconds.toString().padStart(2, '0')}`
  }
  return `${minutes}:${seconds.toString().padStart(2, '0')}`
}

const formatDurationBadge = (seconds: number): string => {
  if (!seconds || seconds <= 0) return '0:00'
  const hours = Math.floor(seconds / 3600)
  const minutes = Math.floor((seconds % 3600) / 60)
  const secs = seconds % 60
  if (hours > 0) {
    return `${hours}:${minutes.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`
  }
  return `${minutes}:${secs.toString().padStart(2, '0')}`
}

// Keep control bar in sync
let currentEventListeners: (() => void)[] = []

watch(
  () => videoPlayer.value,
  (newPlayer) => {
    currentEventListeners.forEach((cleanup) => cleanup())
    currentEventListeners = []

    if (newPlayer) {
      const updatePlayingState = () => {
        videoPlayerComposable.isPlaying.value = !newPlayer.paused
      }
      const onTimeUpdate = () => {
        serverSlides.noteMediaTime(newPlayer.currentTime)
        if (serverSlides.hasPendingSeek.value) return
        singleCurrentTime.value = newPlayer.currentTime
      }
      const onLoadedMeta = () => {
        singleDuration.value = Number.isFinite(newPlayer.duration) ? newPlayer.duration : 0
        singleCurrentTime.value = newPlayer.currentTime
      }

      singleDuration.value = Number.isFinite(newPlayer.duration) ? newPlayer.duration : 0
      singleCurrentTime.value = newPlayer.currentTime || 0
      // Slider is the source of truth — do not read video.volume back, or a
      // mic-selected `volume = 0` on the video would zero the slider.
      applySingleAudioState(singleVolume.value)

      const onBufferWaiting = () => {
        if (slideExtraction.isSlideExtractionEnabled.value) {
          slideExtraction.slideExtractorInstance.value?.pauseForBuffering()
        }
        if (serverSlides.hasPendingSeek.value) isSeekBuffering.value = true
      }
      const onBufferReady = () => {
        slideExtraction.slideExtractorInstance.value?.resumeAfterBuffering()
      }
      const onSeeking = () => {
        if (serverSlides.hasPendingSeek.value) isSeekBuffering.value = true
      }

      newPlayer.addEventListener('play', updatePlayingState)
      newPlayer.addEventListener('pause', updatePlayingState)
      newPlayer.addEventListener('ended', updatePlayingState)
      newPlayer.addEventListener('timeupdate', onTimeUpdate)
      newPlayer.addEventListener('durationchange', onLoadedMeta)
      newPlayer.addEventListener('loadedmetadata', onLoadedMeta)
      newPlayer.addEventListener('waiting', onBufferWaiting)
      newPlayer.addEventListener('canplay', onBufferReady)
      newPlayer.addEventListener('canplaythrough', onBufferReady)
      newPlayer.addEventListener('seeking', onSeeking)

      currentEventListeners.push(() => {
        newPlayer.removeEventListener('play', updatePlayingState)
        newPlayer.removeEventListener('pause', updatePlayingState)
        newPlayer.removeEventListener('ended', updatePlayingState)
        newPlayer.removeEventListener('timeupdate', onTimeUpdate)
        newPlayer.removeEventListener('durationchange', onLoadedMeta)
        newPlayer.removeEventListener('loadedmetadata', onLoadedMeta)
        newPlayer.removeEventListener('waiting', onBufferWaiting)
        newPlayer.removeEventListener('canplay', onBufferReady)
        newPlayer.removeEventListener('canplaythrough', onBufferReady)
        newPlayer.removeEventListener('seeking', onSeeking)
      })

      if (currentStreamData.value && playbackData.value && !isDualStreamSelected.value) {
        nextTick(() => {
          videoPlayerComposable.loadVideoSource()
        })
      }
    }
  },
)

// Buffering hooks for the dual-view capture source (the screen element).
let screenBufferListeners: (() => void)[] = []
watch(
  () => screenVideoPlayer.value,
  (newPlayer) => {
    screenBufferListeners.forEach((cleanup) => cleanup())
    screenBufferListeners = []
    if (newPlayer) {
      const onBufferWaiting = () => {
        if (slideExtraction.isSlideExtractionEnabled.value) {
          slideExtraction.slideExtractorInstance.value?.pauseForBuffering()
        }
        if (serverSlides.hasPendingSeek.value) isSeekBuffering.value = true
      }
      const onBufferReady = () => {
        slideExtraction.slideExtractorInstance.value?.resumeAfterBuffering()
      }
      const onSeeking = () => {
        if (serverSlides.hasPendingSeek.value) isSeekBuffering.value = true
      }
      newPlayer.addEventListener('waiting', onBufferWaiting)
      newPlayer.addEventListener('canplay', onBufferReady)
      newPlayer.addEventListener('canplaythrough', onBufferReady)
      newPlayer.addEventListener('seeking', onSeeking)
      screenBufferListeners.push(() => {
        newPlayer.removeEventListener('waiting', onBufferWaiting)
        newPlayer.removeEventListener('canplay', onBufferReady)
        newPlayer.removeEventListener('canplaythrough', onBufferReady)
        newPlayer.removeEventListener('seeking', onSeeking)
      })
    }
  },
)

watch(isDualStreamSelected, async (isDual) => {
  if (isDual) {
    await nextTick()
    applyDualAudioState()
  } else {
    showDualAudioPanel.value = false
    showDualMorePanel.value = false
    showSpeedPanel.value = false
  }
})

const onFullscreenChange = () => {
  isDualFullscreen.value = document.fullscreenElement === dualVideoContainer.value
  isSingleFullscreen.value = document.fullscreenElement === singleVideoContainer.value
}

// Initial session fetching
onMounted(async () => {
  document.addEventListener('fullscreenchange', onFullscreenChange)
  window.addEventListener('beforeunload', onBeforeUnload)
  window.addEventListener('resize', onWindowResize)
  onWindowResize()
  await nextTick()
  onWindowResize()
  wrapperObserver = new ResizeObserver(() => {
    layoutTick.value += 1
  })
  if (playbackWrapper.value) wrapperObserver.observe(playbackWrapper.value)
  videoPlayerComposable.loadVideoStreams()
  void loadSiblingSessions()
})

onUnmounted(async () => {
  document.removeEventListener('fullscreenchange', onFullscreenChange)
  window.removeEventListener('beforeunload', onBeforeUnload)
  window.removeEventListener('resize', onWindowResize)
  wrapperObserver?.disconnect()
  wrapperObserver = null
  if (document.pictureInPictureElement && document.pictureInPictureElement === videoPlayer.value) {
    try {
      await document.exitPictureInPicture()
    } catch (err) {
      console.error('Error exiting Picture in Picture on unmount:', err)
    }
  }
  // Stops any running extraction, which kicks off the detached auto
  // post-processing run for the folder.
  slideExtraction.cleanupSlideExtraction()
  videoPlayerComposable.cleanup()
  currentEventListeners.forEach((cleanupFn) => cleanupFn())
  currentEventListeners = []
  screenBufferListeners.forEach((cleanupFn) => cleanupFn())
  screenBufferListeners = []
})
</script>

<style scoped>
.mic-audio-track {
  display: none;
}

.playback-page {
  display: flex;
  flex-direction: column;
  height: 100%;
  background-color: var(--bg-page);
  color: var(--text-primary);
  overflow-y: auto;
}

.playback-content-wrapper {
  display: flex;
  max-width: none;
  margin: 0 auto;
  padding: 1.5rem 3rem;
  gap: 1.5rem;
  width: 100%;
  box-sizing: border-box;
}

/* Main video column */
.main-video-section {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
}

/* Fused Player Container */
.player-panel-container {
  position: relative; /* Anchor absolute elements within the player bounds */
  width: 100%;
  aspect-ratio: 16 / 9;
  border-radius: 0.75rem;
  overflow: hidden;
  background-color: #000000;
  border: 1px solid var(--border-color);
}

.player-loading-state {
  height: 100%;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 1rem;
  color: #aaaaaa;
}

/* The hint box below is a fixed width, which widens .error-details past the
   headline's own width — so centre the headline explicitly rather than relying
   on the flex column sizing to content. */
.error-message {
  /* A message may carry its own line break (the live 404 is two rows). */
  white-space: pre-line;
  text-align: center;
}

/* Sits on the always-dark player panel, like .retry-indicator below, so it
   uses white alphas rather than theme surface tokens. */
.error-hint {
  max-width: 34rem;
  margin: 0.5rem auto 0;
  padding: 0.75rem 1rem;
  border: 1px solid rgba(255, 255, 255, 0.15);
  border-radius: 0.5rem;
  font-size: 0.8125rem;
  line-height: 1.5;
  text-align: left;
}

.error-hint-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 1rem;
  margin-top: 0.625rem;
}

.error-hint-link {
  padding: 0;
  border: none;
  background: none;
  color: #ffffff;
  font: inherit;
  text-decoration: underline;
  cursor: pointer;
}

.error-hint-link:hover {
  opacity: 0.8;
}

/* Phone-only player messages. The panel is a hard 16:9, so at 393px wide it is
   ~220px tall — less than half what these need, and content was clipped away.
   Strip the decorative chrome and let the error panel grow to its content;
   desktop keeps all of it, since it has the room. */
@media (max-width: 768px) {
  .player-panel-container.is-error {
    aspect-ratio: auto;
    min-height: 11rem;
  }

  .error-state {
    height: auto;
    gap: 0.75rem;
    padding: 1.25rem 1rem;
    box-sizing: border-box;
  }

  .error-state-icon {
    display: none;
  }

  .error-message {
    margin: 0;
  }

  /* .error-details is a plain block, so the .error-state flex gap does not
     separate these two — the hint keeps its own top margin. */
  .error-hint {
    margin: 0.75rem auto 0;
    padding: 0;
    border: none;
  }

  .error-hint p {
    margin: 0;
  }

  .error-info {
    margin-top: 0.5rem;
    font-size: 0.8125rem;
    text-align: center;
  }

  .playback-position {
    margin: 0;
  }

  /* Preparing playback: the overlay floats over that same short panel, and its
     hint runs to five lines here, so the spinner is what gives. The seek
     overlay keeps its spinner — "Buffering…" alone has nothing else moving. */
  .warming-overlay:not(.seek-buffering-overlay) .warming-spinner {
    display: none;
  }

  .warming-overlay {
    gap: 0.625rem;
    padding: 1rem;
  }

  .warming-hint {
    font-size: 0.75rem;
  }
}

.video-content {
  width: 100%;
  height: 100%;
}

.player-panel {
  width: 100%;
  height: 100%;
  display: flex;
  flex-direction: column;
  overflow: hidden;
}

.empty-stream-notice {
  flex-shrink: 0;
  margin: 0;
  padding: 0.5rem 0.75rem;
  border-bottom: 1px solid var(--warning-border);
  background: var(--warning-bg);
  color: var(--warning);
  font-size: 0.8125rem;
  line-height: 1.5;
}

.video-container {
  position: relative;
  width: 100%;
  flex: 1;
  background-color: #000000;
  overflow: hidden;
}

.video-player {
  width: 100%;
  height: 100%;
  object-fit: contain;
  display: block;
}

.retry-indicator {
  position: absolute;
  top: 50%;
  left: 50%;
  transform: translate(-50%, -50%);
  display: flex;
  align-items: center;
  gap: 0.75rem;
  padding: 0.75rem 1.25rem;
  background-color: rgba(15, 15, 15, 0.95);
  color: #ffffff;
  border-radius: 0.5rem;
  font-size: 0.875rem;
  font-weight: 500;
  z-index: 20;
  backdrop-filter: blur(4px);
}

.retry-spinner {
  width: 1.25rem;
  height: 1.25rem;
  border: 2px solid rgba(255, 255, 255, 0.3);
  border-top-color: white;
  border-radius: 50%;
  animation: spin 1s linear infinite;
}

.warming-overlay {
  position: absolute;
  inset: 0;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 0.875rem;
  padding: 1.5rem;
  text-align: center;
  color: #ffffff;
  background-color: rgba(0, 0, 0, 0.6);
  backdrop-filter: blur(2px);
  z-index: 20;
}

.warming-spinner {
  width: 2.25rem;
  height: 2.25rem;
  border: 3px solid rgba(255, 255, 255, 0.25);
  border-top-color: #ffffff;
  border-radius: 50%;
  animation: spin 1s linear infinite;
}

.warming-title {
  margin: 0;
  font-size: 0.9375rem;
  font-weight: 600;
}

.warming-hint {
  margin: 0;
  max-width: 26.25rem;
  font-size: 0.8125rem;
  line-height: 1.5;
  color: rgba(255, 255, 255, 0.75);
}

.seek-buffering-overlay {
  background-color: rgba(0, 0, 0, 0.45);
  backdrop-filter: none;
  gap: 0.75rem;
}

/* Dual layout */
.dual-playback-shell {
  position: relative;
  display: flex;
  flex-direction: column;
  width: 100%;
  flex: 1;
  min-height: 0;
}

.dual-video-container {
  width: 100%;
  height: 100%;
}

.dual-video-grid {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 1px;
  background-color: #1a1a1a;
  height: 100%;
}

.dual-video-panel {
  position: relative;
  background-color: #000;
  display: flex;
  align-items: center;
  justify-content: center;
}

.dual-video-label {
  position: absolute;
  top: 0.75rem;
  left: 0.75rem;
  z-index: 5;
  padding: 0.25rem 0.5rem;
  border-radius: 0.25rem;
  background-color: rgba(15, 15, 15, 0.8);
  color: #ffffff;
  font-size: 0.75rem;
  font-weight: 600;
}

.dual-video-player {
  width: 100%;
  height: 100%;
  object-fit: contain;
  display: block;
}

/* Video metadata */
.video-info-section {
  margin-top: 1.25rem;
  padding: 0 0.25rem;
}

.video-info-title {
  margin: 0;
  font-family: Roboto, Inter, sans-serif;
  font-size: 1.25rem;
  font-weight: 700;
  line-height: 1.75rem;
  color: var(--text-primary);
}

/* Channel Row (Subscribe button) */
.channel-info-row {
  display: flex;
  justify-content: space-between;
  align-items: center;
  flex-wrap: wrap;
  gap: 1rem;
  margin-top: 0.75rem;
  padding-bottom: 0.75rem;
  border-bottom: 1px solid var(--border-color);
}

.channel-main {
  display: flex;
  align-items: center;
  gap: 0.75rem;
  min-width: 0;
  flex: 1;
}

.instructor-avatar {
  width: 2.5rem;
  height: 2.5rem;
  border-radius: 50%;
  display: flex;
  align-items: center;
  justify-content: center;
  color: #ffffff;
  font-size: 0.875rem;
  font-weight: 700;
  flex-shrink: 0;
}

.channel-text {
  display: flex;
  flex-direction: column;
  min-width: 0;
}

.instructor-name,
.course-name {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.instructor-name {
  font-size: 0.9375rem;
  font-weight: 600;
  color: var(--text-primary);
}

.course-name {
  font-size: 0.75rem;
  color: var(--text-secondary);
  margin-top: 0.125rem;
}

.subscribe-pill {
  background-color: var(--text-primary);
  border-color: var(--text-primary);
  color: var(--bg-page-alt);
  font-weight: 600;
  padding: 0.4375rem 1.125rem;
  height: 2.125rem;
  border-radius: 6.25rem;
  font-size: 0.8125rem;
  margin-left: 1rem;
}

.subscribe-pill.subscribed {
  background-color: var(--bg-hover);
  border-color: var(--border-color);
  color: var(--text-primary);
}

.action-pills {
  display: flex;
  align-items: center;
  gap: 0.5rem;
}

.action-pill-btn {
  background-color: var(--bg-elevated);
  border: 1px solid var(--border-color);
  color: var(--text-primary);
  font-size: 0.8125rem;
  border-radius: 6.25rem;
  height: 2.125rem;
  padding: 0 0.875rem;
}

/* Expandable Description Box */
.description-box {
  background-color: var(--bg-elevated);
  border-radius: 0.75rem;
  padding: 0.75rem 0.875rem;
  margin-top: 0.875rem;
  font-size: 0.875rem;
  line-height: 1.4rem;
  cursor: pointer;
  position: relative;
  transition: background-color 0.15s;
}

.description-box:hover {
  background-color: var(--bg-hover);
}

.description-box.expanded {
  cursor: default;
}

.description-header {
  font-weight: 600;
  color: var(--text-primary);
  margin-bottom: 0.375rem;
}

.description-stats {
  margin-right: 0.5rem;
}

.description-details-content {
  color: var(--text-primary);
  /* Clamp on a line boundary — a fixed max-height sliced the second row of
     text in half on narrow screens. */
  display: -webkit-box;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 2;
  line-clamp: 2;
  overflow: hidden;
}

.description-box.expanded .description-details-content {
  display: block;
  -webkit-line-clamp: none;
  line-clamp: none;
}

.description-details-content p {
  margin: 0.25rem 0;
}

.description-toggle-btn {
  background: transparent;
  border: none;
  font-weight: 600;
  color: var(--text-primary);
  font-size: 0.8125rem;
  cursor: pointer;
  padding: 0;
  margin-top: 0.5rem;
  display: block;
}

/* Sibling Sessions Sidebar Playlist */
.playback-sidebar-playlist {
  position: relative;
  width: 25rem;
  border: 1px solid var(--border-color);
  border-radius: 0.75rem;
  background-color: var(--bg-page-alt);
  display: flex;
  flex-direction: column;
  height: calc(100dvh - var(--header-height) - 3rem);
  flex-shrink: 0;
}

/* Hit target sitting in the 1.5rem gap to the left of the sidebar. */
.playback-resize {
  position: absolute;
  left: -1.5rem;
  top: 0;
  bottom: 0;
  width: 1.5rem;
  cursor: col-resize;
  z-index: 5;
  touch-action: none;
  background: transparent;
}

.playback-resize::after {
  content: '';
  position: absolute;
  top: 0;
  bottom: 0;
  left: 50%;
  width: 1px;
  transform: translateX(-50%);
  background: transparent;
  transition: background 0.12s ease, width 0.12s ease;
}

.playback-resize:hover::after,
.playback-resize.is-dragging::after {
  width: 2px;
  background: var(--accent);
}

.playback-content-wrapper:has(.playback-resize.is-dragging) {
  user-select: none;
  cursor: col-resize;
}

.playlist-header {
  padding: 1rem 1.25rem;
  border-bottom: 1px solid var(--border-color);
  background-color: var(--bg-elevated);
  border-radius: 0.75rem 0.75rem 0 0;
}

.playlist-header .playlist-title {
  margin: 0;
  font-family: Roboto, Inter, sans-serif;
  font-size: 1rem;
  font-weight: 600;
  color: var(--text-primary);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.playlist-header .playlist-subtitle {
  font-size: 0.75rem;
  color: var(--text-secondary);
  margin-top: 0.25rem;
  display: block;
}

.playlist-empty {
  margin: 0;
  padding: 2rem 1rem;
  text-align: center;
  font-size: 0.8125rem;
  color: var(--text-muted);
}

.playlist-loading {
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 3rem 1rem;
}

.playlist-items {
  flex: 1;
  overflow-y: auto;
  padding: 0.5rem 0;
}

.playlist-item-row {
  display: flex;
  align-items: center;
  padding: 0.5rem 0.75rem;
  cursor: pointer;
  transition: background-color 0.15s;
  user-select: none;
  gap: 0.625rem;
}

.playlist-item-row:hover {
  background-color: var(--bg-hover);
}

.playlist-item-row.active-playing {
  background-color: var(--focus-ring);
}

.row-index {
  width: 1.5rem;
  text-align: center;
  font-size: 0.75rem;
  color: var(--text-secondary);
  font-weight: 500;
}

.playlist-item-row.active-playing .row-index {
  color: var(--accent);
  font-weight: 700;
}

.row-thumb {
  position: relative;
  width: 5.5rem;
  aspect-ratio: 16 / 9;
  border-radius: 0.375rem;
  overflow: hidden;
  background-color: var(--bg-elevated);
  flex-shrink: 0;
}

.row-thumb-img {
  width: 100%;
  height: 100%;
  object-fit: cover;
}

.row-duration {
  position: absolute;
  bottom: 0.125rem;
  right: 0.125rem;
  background-color: rgba(15, 15, 15, 0.85);
  color: #ffffff;
  font-size: 0.625rem;
  font-weight: 500;
  padding: 0.0625rem 0.1875rem;
  border-radius: 0.125rem;
}

.row-info {
  flex: 1;
  min-width: 0;
}

.row-title {
  margin: 0;
  font-size: 0.8125rem;
  font-weight: 600;
  color: var(--text-primary);
  line-height: 1.05rem;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.row-date {
  font-size: 0.75rem;
  color: var(--text-secondary);
  margin-top: 0.25rem;
  display: block;
}

/* Cinema Mode overrules */
.playback-page.cinema-mode .playback-content-wrapper {
  max-width: none;
  padding: 0;
  flex-direction: column;
}

.playback-page.cinema-mode .main-video-section {
  width: 100%;
}

.playback-page.cinema-mode .player-panel-container {
  border-left: none;
  border-right: none;
  border-radius: 0;
  height: calc(80vh - var(--header-height));
  max-height: 48rem;
  aspect-ratio: auto;
}

.playback-page.cinema-mode .video-info-section {
  max-width: 80rem;
  width: 100%;
  margin: 1.5rem auto 0;
  padding: 0 1.5rem 2rem;
}

/* Responsive queries */
@media (max-width: 1120px) {
  .playback-content-wrapper {
    flex-direction: column;
  }
  .playback-sidebar-playlist {
    width: 100%;
    height: auto;
    max-height: 25rem;
  }
  .playback-resize {
    display: none;
  }
}

.action-pill-select-wrapper {
  display: inline-flex;
  position: relative;
}

.action-pill-select {
  background-color: var(--bg-elevated);
  border: 1px solid var(--border-color);
  color: var(--text-primary);
  font-size: 0.8125rem;
  border-radius: 6.25rem;
  height: 2.125rem;
  padding: 0 1.75rem 0 0.875rem;
  outline: none;
  cursor: pointer;
  font-family: inherit;
  font-weight: 500;
  appearance: none;
  background-image: url("data:image/svg+xml;charset=utf-8,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='%23888888' stroke-width='2.5' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpolyline points='6 9 12 15 18 9'/%3E%3C/svg%3E");
  background-repeat: no-repeat;
  background-position: right 0.625rem center;
  background-size: 0.75rem;
  transition: background-color 0.2s, border-color 0.2s;
}

.action-pill-select:hover {
  background-color: var(--bg-hover);
  border-color: var(--border-strong);
}

.action-pill-select option {
  background-color: var(--bg-modal);
  color: var(--text-primary);
}

@media (max-width: 768px) {
  .playback-content-wrapper {
    padding: 0.5rem;
    gap: 1rem;
  }
  .player-panel-container {
    border-radius: 0.5rem;
  }
}

@media (max-width: 640px) {
  .video-info-title {
    font-size: 1.0625rem;
    line-height: 1.5rem;
  }
  /* Full-width action row: the stream <select> and Refresh share the line
     rather than each claiming a pill's worth of the title row. */
  .action-pills {
    margin-top: 0.25rem;
    width: 100%;
  }
  .action-pill-select-wrapper,
  .action-pill-select {
    flex: 1;
    min-width: 0;
  }
  .action-pill-btn {
    flex-shrink: 0;
  }
  .subscribe-pill {
    margin-left: 0.5rem;
  }
  .description-box {
    padding: 0.75rem;
  }
}

/* Captions over the video, sized off the player's width. */
.video-container,
.dual-playback-shell {
  container-type: inline-size;
}

.caption-layer {
  position: absolute;
  left: 0;
  right: 0;
  bottom: 20px;
  z-index: var(--z-dropdown);
  display: flex;
  justify-content: center;
  padding: 0 5%;
  pointer-events: none;
  transition: bottom 0.2s ease;
}

.caption-layer.above-controls {
  bottom: 68px;
}

.caption-text {
  max-width: 100%;
  padding: 4px 12px;
  border-radius: 4px;
  background-color: rgba(0, 0, 0, 0.72);
  color: var(--text-on-fill);
  font-size: clamp(13px, 2.2cqw, 28px);
  line-height: 1.4;
  text-align: center;
}
</style>

<style scoped src="./playerControlBar.css"></style>
