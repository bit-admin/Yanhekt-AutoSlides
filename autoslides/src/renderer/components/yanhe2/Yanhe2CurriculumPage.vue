<template>
  <div class="yanhe2-curriculum">
    <PageBanner
      v-if="yanhe2SignedIn && problem"
      tone="danger"
      :recheck-label="$t('yanhe2Calendar.retry')"
      :busy="loading"
      @recheck="refresh"
    >
      {{ problemText }}
    </PageBanner>

    <!-- Same title bands as Recorded: a centered title over the course grid,
         Back + the course title over its sessions. -->
    <div v-if="selected" class="header header--course">
      <div class="header-main">
        <button type="button" class="btn back-btn" @click="goBack">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true">
            <polyline points="15,18 9,12 15,6"/>
          </svg>
          {{ $t('sessions.backToCourses') }}
        </button>
        <h2 :title="selected.title">{{ selected.title }}</h2>
        <!-- The same course's sessions on Yanhekt (Recorded). -->
        <button
          type="button"
          class="btn expand-btn"
          :title="$t('courseTwin.findOnYanhekt')"
          :disabled="findingTwin"
          @click="findOnYanhekt"
        >
          <span v-if="findingTwin" class="spinning-ring" aria-hidden="true"></span>
          <svg v-else width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <circle cx="11" cy="11" r="8"/>
            <line x1="21" y1="21" x2="16.65" y2="16.65"/>
          </svg>
        </button>
        <!-- Pins on both sites, like the Recorded page's pin. -->
        <button
          type="button"
          class="btn expand-btn pin-btn"
          :class="{ active: pinned }"
          :title="pinned ? $t('sessions.unpin') : $t('sessions.pin')"
          @click="togglePin"
        >
          <svg width="16" height="16" viewBox="0 0 24 24" :fill="pinned ? 'currentColor' : 'none'" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <path d="M12 17v5"/>
            <path d="M9 10.76a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 5 15.24V16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-.76a2 2 0 0 0-1.11-1.79l-1.78-.9A2 2 0 0 1 15 10.76V7a1 1 0 0 1 1-1 2 2 0 0 0 0-4H8a2 2 0 0 0 0 4 1 1 0 0 1 1 1z"/>
          </svg>
        </button>
        <button
          v-if="playlistsAvailable"
          type="button"
          class="btn expand-btn"
          :title="$t('playlists.add')"
          :aria-label="$t('playlists.add')"
          :disabled="!!preparingPlaylistCourse"
          @click="addToPlaylist"
        >
          <span v-if="preparingPlaylistCourse === selected.courseId" class="spinning-ring" aria-hidden="true"></span>
          <PlaylistAddIcon v-else />
        </button>
        <button type="button" class="btn expand-btn" :aria-expanded="showDetails" @click="showDetails = !showDetails">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" :class="{ rotated: showDetails }" aria-hidden="true">
            <polyline points="6,9 12,15 18,9"/>
          </svg>
        </button>
      </div>
      <div v-show="showDetails" class="course-details">
        <div v-if="selected.teacher" class="course-detail-item">
          <span class="detail-label">{{ $t('playback.instructor') }}</span>
          <span class="detail-value">{{ selected.teacher }}</span>
        </div>
        <div v-if="termLabel(selected)" class="course-detail-item">
          <span class="detail-label">{{ $t('sessions.academicTerm') }}</span>
          <span class="detail-value">{{ termLabel(selected) }}</span>
        </div>
        <div v-if="classrooms.length > 0" class="course-detail-item">
          <span class="detail-label">{{ $t('sessions.classrooms') }}</span>
          <span class="detail-value">{{ classrooms.join(', ') }}</span>
        </div>
        <div v-if="selected.college" class="course-detail-item">
          <span class="detail-label">{{ $t('sessions.college') }}</span>
          <span class="detail-value">{{ selected.college }}</span>
        </div>
      </div>
    </div>
    <div v-else class="header">
      <h2 class="page-title">{{ $t('yanhe2Curriculum.title') }}</h2>
    </div>

    <div class="content">
      <SignedOutPanel v-if="!yanhe2ActiveBadge" :title="$t('yanhe2Curriculum.signInMain')" />

      <!-- Signed in to AutoSlides, but no live Yanhe 2.0 session for this account. -->
      <div v-else-if="!yanhe2SignedIn" class="connect">
        <template v-if="yanhe2MenuPhase !== 'idle'">
          <div class="spinner"></div>
          <p class="connect-hint">{{ $t('yanhe2Calendar.connecting') }}</p>
        </template>
        <template v-else>
          <span class="connect-title">{{ $t('yanhe2Curriculum.connectTitle') }}</span>
          <p class="connect-hint">{{ $t('yanhe2Curriculum.connectHint') }}</p>
          <button type="button" class="btn btn--primary" @click="requestYanhe2SsoSignIn">
            {{ $t('yanhe2Calendar.connectButton') }}
          </button>
        </template>
      </div>

      <!-- One course's sessions -->
      <template v-else-if="selected">
        <div v-if="sessionsLoading && sessions.length === 0" class="loading-state">
          <div class="spinner"></div>
          <p>{{ $t('yanhe2Curriculum.loadingSessions') }}</p>
        </div>
        <!-- A course with no sessions attached is a normal answer, not an error. -->
        <EmptySetState
          v-else-if="sessionsLoaded && sessions.length === 0"
          :title="$t('yanhe2Curriculum.noSessions')"
          :hint="$t('yanhe2Curriculum.noSessionsHint')"
        />
        <div v-else class="sessions-container">
          <!-- The Recorded sessions page's batch buttons and row chips: Add to Tasks
               (server slides when Yanhe 2.0 has them, else extraction in the player)
               and subtitles on the first row, the Recorded page's three
               downloads on the second. Always shown; whether a recording has slides,
               a transcript or a Yanhekt twin is found out on click. -->
          <div class="batch-rows">
            <div class="batch-actions">
              <button type="button" class="btn batch-btn" :disabled="addingAll" @click="addAllToTasks">
                <span v-if="addingAll" class="batch-lead spinning-ring" aria-hidden="true"></span>
                <svg v-else class="batch-lead" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                  <path d="M12 5v14M5 12h14"/>
                </svg>
                <span class="batch-label">{{ $t('sessions.addAllToTasks') }}</span>
                <svg class="batch-trail" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                  <path d="M9 11l3 3 8-8"/>
                  <path d="M21 12c0 4.97-4.03 9-9 9s-9-4.03-9-9 4.03-9 9-9c1.66 0 3.22.45 4.56 1.24"/>
                </svg>
              </button>
              <button type="button" class="btn batch-btn" :disabled="addingAllSubtitles" @click="downloadAllSubtitles">
                <span v-if="addingAllSubtitles" class="batch-lead spinning-ring" aria-hidden="true"></span>
                <svg v-else class="batch-lead" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                  <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/>
                  <polyline points="7,10 12,15 17,10"/>
                  <line x1="12" y1="15" x2="12" y2="3"/>
                </svg>
                <span class="batch-label">{{ $t('yanhe2Curriculum.downloadAllSubtitles') }}</span>
                <svg class="batch-trail" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                  <rect x="2" y="5" width="20" height="14" rx="2"/>
                  <path d="M10.5 10.2a2.2 2.2 0 1 0 0 3.6"/>
                  <path d="M17 10.2a2.2 2.2 0 1 0 0 3.6"/>
                </svg>
              </button>
            </div>
            <!-- The Recorded page's three download buttons, from Yanhe 2.0. -->
            <div class="batch-actions">
              <button type="button" class="btn batch-btn" :disabled="downloadingAll !== null" @click="downloadAll('camera')">
                <span v-if="downloadingAll === 'camera'" class="batch-lead spinning-ring" aria-hidden="true"></span>
                <svg v-else class="batch-lead" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                  <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/>
                  <polyline points="7,10 12,15 17,10"/>
                  <line x1="12" y1="15" x2="12" y2="3"/>
                </svg>
                <span class="batch-label">{{ $t('sessions.downloadAllCamera') }}</span>
                <svg class="batch-trail" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                  <path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z"/>
                  <circle cx="12" cy="13" r="4"/>
                </svg>
              </button>
              <button type="button" class="btn batch-btn" :disabled="downloadingAll !== null" @click="downloadAll('screen')">
                <span v-if="downloadingAll === 'screen'" class="batch-lead spinning-ring" aria-hidden="true"></span>
                <svg v-else class="batch-lead" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                  <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/>
                  <polyline points="7,10 12,15 17,10"/>
                  <line x1="12" y1="15" x2="12" y2="3"/>
                </svg>
                <span class="batch-label">{{ $t('sessions.downloadAllScreen') }}</span>
                <svg class="batch-trail" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                  <rect x="2" y="3" width="20" height="14" rx="2" ry="2"/>
                  <line x1="8" y1="21" x2="16" y2="21"/>
                  <line x1="12" y1="17" x2="12" y2="21"/>
                </svg>
              </button>
              <button type="button" class="btn batch-btn" :disabled="downloadingAll !== null" @click="downloadAll('audio')">
                <span v-if="downloadingAll === 'audio'" class="batch-lead spinning-ring" aria-hidden="true"></span>
                <svg v-else class="batch-lead" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                  <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/>
                  <polyline points="7,10 12,15 17,10"/>
                  <line x1="12" y1="15" x2="12" y2="3"/>
                </svg>
                <span class="batch-label">{{ $t('sessions.downloadAllAudio') }}</span>
                <svg class="batch-trail" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                  <rect x="9" y="2" width="6" height="11" rx="3"/>
                  <path d="M5 10v1a7 7 0 0 0 14 0v-1"/>
                  <line x1="12" y1="18" x2="12" y2="22"/>
                </svg>
              </button>
            </div>
          </div>
          <div class="sessions-list custom-scrollbar">
            <div
              v-for="s in sessions"
              :key="s.subId"
              :class="['session-item', { playable: isYanhe2Playable(s.status) }]"
              :role="isYanhe2Playable(s.status) ? 'button' : undefined"
              :tabindex="isYanhe2Playable(s.status) ? 0 : undefined"
              @click="openYanhe2Session(s)"
              @keydown.enter.self="openYanhe2Session(s)"
            >
              <span class="session-icon">
                <!-- Same generic-video glyph the Recorded sessions list uses. -->
                <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                  <rect x="3" y="5" width="18" height="14" rx="2"/>
                  <path d="M10 9l5 3-5 3V9z" fill="currentColor" stroke="none"/>
                </svg>
              </span>
              <span class="session-info">
                <span class="session-title">{{ sessionTitle(s) }}</span>
                <span class="session-meta">
                  <span v-if="clockLine(s)" class="session-time">{{ clockLine(s) }}</span>
                  <span v-if="s.room">{{ s.room }}</span>
                  <span v-if="s.teacher" class="session-teacher">{{ s.teacher }}</span>
                </span>
              </span>
              <span class="session-actions">
                <span v-if="s.status !== 'unknown'" :class="['session-status', `status-${s.status}`]">
                  {{ $t(`yanhe2Calendar.status.${s.status}`) }}
                </span>
                <!-- [+] [Tasks] : this recording to Tasks — its server slides when Yanhe 2.0
                     has some, otherwise extracted in the player. Inert on every other row. -->
                <button
                  type="button"
                  class="action-btn action-pair"
                  :title="$t('sessions.addToTask')"
                  :disabled="s.status !== 'playable' || isSavingYanhe2Slides(s.subId)"
                  @click.stop="addToTasks(s)"
                >
                  <span v-if="isSavingYanhe2Slides(s.subId)" class="spinning-ring spinning-ring--sm" aria-hidden="true"></span>
                  <svg v-else width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                    <path d="M12 5v14M5 12h14"/>
                  </svg>
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                    <path d="M9 11l3 3 8-8"/>
                    <path d="M21 12c0 4.97-4.03 9-9 9s-9-4.03-9-9 4.03-9 9-9c1.66 0 3.22.45 4.56 1.24"/>
                  </svg>
                </button>
                <!-- [⤓ 📷] : download this recording's camera through Download, filed under the Yanhekt lecture. -->
                <button
                  type="button"
                  class="action-btn action-pair"
                  :title="$t('sessions.downloadCamera')"
                  :disabled="s.status !== 'playable' || isPreparingYanhe2Download(s.subId)"
                  @click.stop="downloadRecording(s, 'camera')"
                >
                  <span v-if="isPreparingYanhe2Download(s.subId, 'camera')" class="spinning-ring spinning-ring--sm" aria-hidden="true"></span>
                  <svg v-else width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                    <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/>
                    <polyline points="7,10 12,15 17,10"/>
                    <line x1="12" y1="15" x2="12" y2="3"/>
                  </svg>
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                    <path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z"/>
                    <circle cx="12" cy="13" r="4"/>
                  </svg>
                </button>
                <!-- [⤓ 🖥] : download this recording's screen through Download, filed under the Yanhekt lecture. -->
                <button
                  type="button"
                  class="action-btn action-pair"
                  :title="$t('sessions.downloadScreen')"
                  :disabled="s.status !== 'playable' || isPreparingYanhe2Download(s.subId)"
                  @click.stop="downloadRecording(s, 'screen')"
                >
                  <span v-if="isPreparingYanhe2Download(s.subId, 'screen')" class="spinning-ring spinning-ring--sm" aria-hidden="true"></span>
                  <svg v-else width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                    <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/>
                    <polyline points="7,10 12,15 17,10"/>
                    <line x1="12" y1="15" x2="12" y2="3"/>
                  </svg>
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                    <rect x="2" y="3" width="20" height="14" rx="2" ry="2"/>
                    <line x1="8" y1="21" x2="16" y2="21"/>
                    <line x1="12" y1="17" x2="12" y2="21"/>
                  </svg>
                </button>
                <!-- [⤓ 🎙] : download this recording's classroom mic through Download, filed under the Yanhekt lecture. -->
                <button
                  type="button"
                  class="action-btn action-pair"
                  :title="$t('sessions.downloadAudio')"
                  :disabled="s.status !== 'playable' || isPreparingYanhe2Download(s.subId)"
                  @click.stop="downloadRecording(s, 'audio')"
                >
                  <span v-if="isPreparingYanhe2Download(s.subId, 'audio')" class="spinning-ring spinning-ring--sm" aria-hidden="true"></span>
                  <svg v-else width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                    <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/>
                    <polyline points="7,10 12,15 17,10"/>
                    <line x1="12" y1="15" x2="12" y2="3"/>
                  </svg>
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                    <rect x="9" y="2" width="6" height="11" rx="3"/>
                    <path d="M5 10v1a7 7 0 0 0 14 0v-1"/>
                    <line x1="12" y1="18" x2="12" y2="22"/>
                  </svg>
                </button>
                <!-- [download] [CC] : this recording's transcript as subtitles, through Download.
                     The CC glyph is the player's captions button. -->
                <button
                  type="button"
                  class="action-btn action-pair"
                  :title="$t('yanhe2Curriculum.downloadSubtitles')"
                  :disabled="s.status !== 'playable' || isPreparingYanhe2Subtitles(s.subId)"
                  @click.stop="downloadSubtitles(s)"
                >
                  <span v-if="isPreparingYanhe2Subtitles(s.subId)" class="spinning-ring spinning-ring--sm" aria-hidden="true"></span>
                  <svg v-else width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                    <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/>
                    <polyline points="7,10 12,15 17,10"/>
                    <line x1="12" y1="15" x2="12" y2="3"/>
                  </svg>
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                    <rect x="2" y="5" width="20" height="14" rx="2"/>
                    <path d="M10.5 10.2a2.2 2.2 0 1 0 0 3.6"/>
                    <path d="M17 10.2a2.2 2.2 0 1 0 0 3.6"/>
                  </svg>
                </button>
              </span>
            </div>
          </div>
        </div>
      </template>

      <!-- Enrolled courses -->
      <template v-else>
        <div v-if="coursesLoading && courses.length === 0" class="loading-state">
          <div class="spinner"></div>
          <p>{{ $t('yanhe2Curriculum.loading') }}</p>
        </div>
        <EmptySetState
          v-else-if="coursesLoaded && courses.length === 0"
          :title="$t('yanhe2Curriculum.noCourses')"
          :hint="$t('yanhe2Curriculum.noCoursesHint')"
        />
        <template v-else>
          <!-- The Recorded course grid: 16 cards a page, 4 × 4. -->
          <div class="courses-grid custom-scrollbar">
            <div
              v-for="course in pageCourses"
              :key="course.courseId"
              class="course-card"
              role="button"
              tabindex="0"
              @click="openCourse(course)"
              @keydown.enter="openCourse(course)"
            >
              <div class="course-id">#{{ course.courseId }}</div>
              <div class="course-info">
                <h3 class="course-title" :title="course.title">{{ course.title }}</h3>
                <p class="course-instructor">{{ course.teacher }}</p>
                <p class="course-time">{{ termLabel(course) }}</p>
                <p v-if="course.college" class="course-section">{{ course.college }}</p>
              </div>
            </div>
          </div>
          <div v-if="courses.length > 0" class="pagination">
            <button type="button" class="btn page-btn" :disabled="page === 1" @click="page--">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true">
                <polyline points="15,18 9,12 15,6"/>
              </svg>
            </button>
            <span class="page-info">{{ page }} / {{ pageCount }}</span>
            <button type="button" class="btn page-btn" :disabled="page === pageCount" @click="page++">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true">
                <polyline points="9,18 15,12 9,6"/>
              </svg>
            </button>
          </div>
        </template>
      </template>
    </div>
  </div>
</template>

<script setup lang="ts">
// Yanhe 2.0 → Curriculum. The account's enrolled courses (aita's 我的课程), then
// one course's sessions in the same page, then the Yanhe 2.0 playback tab.
// Of the Recorded sessions page's actions it has these, each a row chip and a
// batch button: a session to Tasks (its server slides, or extraction in the player), its transcript as
// subtitles, and its camera, screen and mic recordings through Download.
import { computed, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { localeTag } from '@shared/i18n'
import { beijingClock, beijingDate, lessonRange, type Yanhe2CalendarSession } from '@common/yanhe2Calendar'
import type { Yanhe2Course } from '@common/yanhe2Curriculum'
import type { Yanhe2DownloadKind } from '@common/yanhe2Download'
import { isYanhe2Playable } from '@common/yanhe2Playback'
import { navigationStore } from '@features/course/navigationStore'
import { isYanhe2Pinned, toggleYanhe2Pin } from '@features/course/pinnedCourses'
import { playlistsAvailable } from '@features/course/playlists'
import {
  requestYanhe2SsoSignIn,
  yanhe2ActiveBadge,
  yanhe2MenuPhase,
  yanhe2SignedIn,
} from '@features/platform/yanhe2AccountUi'
import { useYanhe2Curriculum } from '@features/yanhe2/useYanhe2Curriculum'
import {
  addAllYanhe2Tasks,
  addYanhe2Task,
  isAddingAllYanhe2Slides,
  isSavingYanhe2Slides,
} from '@features/yanhe2/yanhe2SlideSave'
import {
  downloadAllYanhe2Recordings,
  downloadYanhe2Recording,
  isPreparingYanhe2Download,
  yanhe2DownloadAllKind,
} from '@features/yanhe2/yanhe2Download'
import {
  downloadAllYanhe2Subtitles,
  downloadYanhe2Subtitles,
  isAddingAllYanhe2Subtitles,
  isPreparingYanhe2Subtitles,
} from '@features/yanhe2/yanhe2SubtitleDownload'
import { academicTermLabel } from '@shared/i18n/displayNames'
import PlaylistAddIcon from '../course/PlaylistAddIcon.vue'
import EmptySetState from '../shell/EmptySetState.vue'
import PageBanner from '../shell/PageBanner.vue'
import SignedOutPanel from '../shell/SignedOutPanel.vue'
import { addYanhe2ToPlaylist, preparingPlaylistCourse } from './addYanhe2ToPlaylist'
import { openYanhektTwin } from './openCourseTwin'
import { openYanhe2Session } from './openYanhe2Session'

const { t } = useI18n()

const {
  courses,
  coursesLoading,
  coursesProblem,
  coursesLoaded,
  selected,
  sessions,
  sessionsLoading,
  sessionsProblem,
  sessionsLoaded,
  refresh,
  openCourse,
  backToCourses,
} = useYanhe2Curriculum({
  badge: yanhe2ActiveBadge,
  signedIn: yanhe2SignedIn,
  active: computed(() => navigationStore.activeNav.value === 'yanhe2-curriculum'),
})

// Main hands over the whole enrolled list, so paging is local: the same 16 a
// page as the Recorded grid.
const PAGE_SIZE = 16
const page = ref(1)
const pageCount = computed(() => Math.max(1, Math.ceil(courses.value.length / PAGE_SIZE)))
const pageCourses = computed(() => courses.value.slice((page.value - 1) * PAGE_SIZE, page.value * PAGE_SIZE))
// A refresh that comes back shorter must not leave the grid on a page that is gone.
watch(pageCount, (count) => {
  if (page.value > count) page.value = count
})

const problem = computed(() => (selected.value ? sessionsProblem.value : coursesProblem.value))
const loading = computed(() => (selected.value ? sessionsLoading.value : coursesLoading.value))
const problemText = computed(() => {
  if (problem.value === 'network') return t('yanhe2Calendar.errorNetwork')
  return selected.value ? t('yanhe2Curriculum.errorDetailFailed') : t('yanhe2Curriculum.errorFailed')
})

// `2026-2027` + `1` → the same worded term the Recorded cards show; aita's own
// `2026-2027-1` when the row carried no term fields.
const termLabel = (course: Yanhe2Course) => academicTermLabel(course.schoolYear, course.semester, course.term)

// The Recorded sessions page's details panel, closed until asked for, and
// closed again for the next course.
const showDetails = ref(false)
watch(() => selected.value?.courseId, () => {
  showDetails.value = false
})

const pinned = computed(() => !!selected.value && isYanhe2Pinned(selected.value.courseId))
// The request is built field by field, so the reactive row never crosses IPC.
const togglePin = () => {
  if (selected.value) void toggleYanhe2Pin(selected.value)
}

// To the playlist the course was opened from, else to the course grid. The
// playlist first: this page then is not active and does not load its grid.
const goBack = () => {
  navigationStore.returnToPlaylist()
  backToCourses()
}

const addToPlaylist = () => {
  const course = selected.value
  const account = yanhe2ActiveBadge.value
  if (!course || !account) return
  void addYanhe2ToPlaylist(account, course, () =>
    yanhe2ActiveBadge.value === account &&
    selected.value?.courseId === course.courseId &&
    navigationStore.activeNav.value === 'yanhe2-curriculum')
}

const findingTwin = ref(false)
const findOnYanhekt = async () => {
  const course = selected.value
  if (!course || !yanhe2ActiveBadge.value || findingTwin.value) return
  findingTwin.value = true
  try {
    await openYanhektTwin(yanhe2ActiveBadge.value, course.courseId)
  } finally {
    findingTwin.value = false
  }
}

// The course row names no room; its sessions do.
// The title bar's Info tab chip reads "Sessions" on a sessions list, as it does
// for Recorded.
watch(
  () => selected.value !== null,
  (onSessions) => {
    navigationStore.yanhe2OnSessions.value = onSessions
  },
  { immediate: true },
)

const classrooms = computed(() => [...new Set(sessions.value.map((s) => s.room).filter(Boolean))])

// The row's title is its date and lessons: every row of the list is the same course.
const sessionTitle = (s: Yanhe2CalendarSession) => {
  const range = lessonRange(s.subTitle)
  const lessons = !range
    ? ''
    : range.from === range.to
      ? t('yanhe2Calendar.lesson', { n: range.from })
      : t('yanhe2Calendar.lessons', { from: range.from, to: range.to })
  if (!s.startAt) return s.subTitle || s.title
  // The session's Beijing day, formatted as UTC so the viewer's zone cannot shift it.
  const day = new Intl.DateTimeFormat(localeTag(), {
    weekday: 'short',
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    timeZone: 'UTC',
  }).format(new Date(`${beijingDate(s.startAt * 1000)}T00:00:00Z`))
  return [day, lessons].filter(Boolean).join(' · ')
}

// Add to Tasks, recordings only: server slides when Yanhe 2.0 has them,
// otherwise an extraction task that plays the recording in the Yanhe 2.0
// player. A refusal is a message box.
const addingAll = computed(() => isAddingAllYanhe2Slides())
const saveRequest = (s: Yanhe2CalendarSession) => ({
  account: yanhe2ActiveBadge.value ?? '',
  courseId: s.courseId,
  subId: s.subId,
})
const addToTasks = (s: Yanhe2CalendarSession) => {
  if (yanhe2ActiveBadge.value) void addYanhe2Task(saveRequest(s), s)
}
const addAllToTasks = () => {
  if (!yanhe2ActiveBadge.value) return
  void addAllYanhe2Tasks(
    sessions.value.filter((s) => s.status === 'playable').map((s) => ({ request: saveRequest(s), session: s })),
  )
}

// Subtitles from a recording's transcript, through Download. Nothing is open
// here, so each click first checks the lecture's mic the way the player does.
const addingAllSubtitles = computed(() => isAddingAllYanhe2Subtitles())
const downloadSubtitles = (s: Yanhe2CalendarSession) => {
  if (yanhe2ActiveBadge.value) void downloadYanhe2Subtitles(saveRequest(s))
}
const downloadAllSubtitles = () => {
  if (!yanhe2ActiveBadge.value) return
  void downloadAllYanhe2Subtitles(sessions.value.filter((s) => s.status === 'playable').map(saveRequest))
}

// Recordings, through Download, filed under the same lecture on Yanhekt (found
// on click; one that is not there gets a message box).
const downloadingAll = computed(() => yanhe2DownloadAllKind())
const downloadRecording = (s: Yanhe2CalendarSession, kind: Yanhe2DownloadKind) => {
  if (yanhe2ActiveBadge.value) void downloadYanhe2Recording(saveRequest(s), [kind])
}
const downloadAll = (kind: Yanhe2DownloadKind) => {
  if (!yanhe2ActiveBadge.value) return
  void downloadAllYanhe2Recordings(sessions.value.filter((s) => s.status === 'playable').map(saveRequest), kind)
}

const clockLine = (s: Yanhe2CalendarSession) => {
  const start = beijingClock(s.startAt)
  const end = beijingClock(s.endAt)
  return start && end ? `${start} – ${end}` : start
}
</script>

<style scoped>
.yanhe2-curriculum {
  display: flex;
  flex-direction: column;
  height: 100%;
  background-color: var(--bg-surface);
  color: var(--text-primary);
}

/* Same tinted title band as the Recorded course grid. */
.header {
  flex-shrink: 0;
  padding: 18px 16px;
  background-color: var(--bg-elevated);
  border-bottom: 1px solid var(--border-color);
  margin-bottom: 36px;
}

.page-title {
  margin: 0;
  font-size: 19px;
  font-weight: 600;
  letter-spacing: -0.2px;
  text-align: center;
}

/* …and the Recorded sessions page's: Back, the course, and its details panel. */
.header--course {
  padding: 0;
  margin-bottom: 24px;
}

.header-main {
  display: flex;
  align-items: center;
  gap: 16px;
  padding: 16px 24px;
}

.back-btn {
  flex-shrink: 0;
}

.header-main h2 {
  flex: 1;
  min-width: 0;
  margin: 0;
  font-size: 19px;
  font-weight: 600;
  letter-spacing: -0.2px;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

/* Square 32×32 icon button — padding:0 so .btn's own padding does not crush the chevron. */
.expand-btn {
  flex-shrink: 0;
  width: 32px;
  height: 32px;
  padding: 0;
}

.expand-btn svg {
  transition: transform 0.2s;
}

/* Same as the Recorded page's pin. */
.pin-btn.active {
  color: var(--text-primary);
}

.expand-btn svg.rotated {
  transform: rotate(180deg);
}

.course-details {
  padding: 16px 24px;
  border-top: 1px solid var(--border-color);
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(200px, 1fr));
  gap: 12px;
}

.course-detail-item {
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.detail-label {
  font-size: 12px;
  font-weight: 600;
  color: var(--text-secondary);
  text-transform: uppercase;
  letter-spacing: 0.5px;
}

.detail-value {
  font-size: 14px;
  color: var(--text-primary);
  font-weight: 500;
}

.content {
  flex: 1;
  display: flex;
  flex-direction: column;
  min-height: 0;
  padding: 0 24px 16px;
}

.connect {
  flex: 1;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 12px;
  text-align: center;
}

.connect-title {
  font-size: 14px;
  font-weight: 600;
}

.connect-hint {
  margin: 0 0 4px;
  max-width: 28rem;
  font-size: 13px;
  line-height: 1.45;
  color: var(--text-muted);
}

.loading-state {
  flex: 1;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 12px;
  color: var(--text-secondary);
}

.spinner {
  width: 24px;
  height: 24px;
  border: 2px solid var(--border-color);
  border-top-color: var(--accent);
  border-radius: 50%;
  animation: yanhe2-curriculum-spin 0.8s linear infinite;
}

@keyframes yanhe2-curriculum-spin {
  to { transform: rotate(360deg); }
}

/* The Recorded grid: a page is 16 cards, 4 columns × 4 rows stretched to fill
   the height. Rows share extra space (1fr) but never shrink below the card's
   own content (min-content); a short window scrolls instead of clipping. */
.courses-grid {
  display: grid;
  grid-template-columns: repeat(4, 1fr);
  grid-template-rows: repeat(4, minmax(min-content, 1fr));
  gap: 12px;
  flex: 1;
  overflow-y: auto;
  padding-right: 8px;
  min-height: 0;
}

@media (max-width: 1200px) {
  .courses-grid {
    grid-template-columns: repeat(3, 1fr);
  }
}

@media (max-width: 900px) {
  .courses-grid {
    grid-template-columns: repeat(2, 1fr);
  }
}

@media (max-width: 600px) {
  .courses-grid {
    grid-template-columns: 1fr;
  }
}

/* Same card as CoursePage. */
.course-card {
  display: flex;
  flex-direction: column;
  padding: 12px;
  border: 1px solid var(--border-color);
  border-radius: 8px;
  background-color: var(--bg-card);
  cursor: pointer;
  transition: all 0.2s;
  position: relative;
  overflow: hidden;
}

.course-card:hover {
  border-color: var(--border-strong);
  box-shadow: 0 1px 3px var(--shadow-sm);
}

.course-card:focus-visible,
.session-item.playable:focus-visible {
  outline: 2px solid var(--focus-ring);
  outline-offset: 2px;
}

.course-id {
  position: absolute;
  top: 8px;
  right: 8px;
  padding: 2px 6px;
  border-radius: 3px;
  font-size: 10px;
  font-weight: 600;
  background-color: var(--border-color);
  color: var(--text-secondary);
}

.course-info {
  text-align: left;
  padding-top: 18px;
  flex: 1;
  display: flex;
  flex-direction: column;
  min-height: 0;
}

/* Two fixed 15px line boxes: see CoursePage for why `min-height` must match the clamp exactly. */
.course-title {
  margin: 0 0 10px 0;
  font-size: 12px;
  font-weight: 600;
  color: var(--text-primary);
  line-height: 15px;
  display: -webkit-box;
  -webkit-line-clamp: 2;
  line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
  min-height: 30px;
}

.course-instructor,
.course-time,
.course-section {
  margin: 0 0 4px 0;
  font-size: 10px;
  color: var(--text-muted);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.course-instructor {
  color: var(--text-secondary);
  font-weight: 500;
}

.course-section {
  font-size: 9px;
}

.pagination {
  display: flex;
  justify-content: center;
  align-items: center;
  gap: 16px;
  margin-top: 12px;
  padding-top: 12px;
  border-top: 1px solid var(--border-color);
  flex-shrink: 0;
}

/* Square 32×32 icon button — padding:0 so .btn's own padding does not crush the chevron. */
.page-btn {
  width: 32px;
  height: 32px;
  padding: 0;
}

.page-info {
  font-size: 14px;
  color: var(--text-secondary);
  min-width: 60px;
  text-align: center;
}

/* The Recorded sessions page's batch row and spacing; its buttons share the row equally. */
.sessions-container {
  container-type: inline-size;
  flex: 1;
  display: flex;
  flex-direction: column;
  min-height: 0;
  margin-top: 16px;
}

.batch-rows {
  display: flex;
  flex-direction: column;
  gap: 8px;
  margin-bottom: 16px;
}

.batch-actions {
  display: flex;
  gap: 8px;
}

.batch-btn {
  flex: 1 1 0;
  min-width: 0;
  display: grid;
  grid-template-columns: 16px 1fr 16px;
  align-items: center;
  gap: 7px;
  min-height: 38px;
  padding: 0 10px;
  border: 1px solid var(--border-color);
  border-radius: 8px;
  color: var(--text-primary);
  font-weight: 500;
  transition: background-color 0.15s, border-color 0.15s, color 0.15s;
}

.batch-label {
  text-align: center;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.batch-lead,
.batch-trail {
  color: var(--text-secondary);
}

.batch-btn:hover:not(:disabled) .batch-lead,
.batch-btn:hover:not(:disabled) .batch-trail {
  color: var(--text-primary);
}

/* What a busy button shows in place of its leading glyph. */
.spinning-ring {
  box-sizing: border-box;
  width: 16px;
  height: 16px;
  border: 2px solid var(--border-color);
  border-top-color: var(--text-secondary);
  border-radius: 50%;
  animation: yanhe2-curriculum-spin 0.8s linear infinite;
}

.spinning-ring--sm {
  width: 14px;
  height: 14px;
}

/* Same rows as the Recorded sessions list. */
.sessions-list {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 2px;
  padding-right: 10px;
}

.session-item {
  display: flex;
  align-items: center;
  gap: 12px;
  flex-shrink: 0;
  box-sizing: border-box;
  width: 100%;
  min-height: 48px;
  padding: 10px 14px;
  border: 1px solid var(--border-color);
  border-radius: 8px;
  background-color: var(--bg-card);
  font: inherit;
  color: inherit;
  text-align: left;
}

/* Only a session with something to play gets the pointer and hover. */
.session-item.playable {
  cursor: pointer;
  transition: border-color 0.2s, box-shadow 0.2s;
}

.session-item.playable:hover {
  border-color: var(--border-strong);
  box-shadow: 0 1px 3px var(--shadow-sm);
}

.session-icon {
  display: flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
  color: var(--text-secondary);
}

.session-item:not(.playable) .session-icon,
.session-item:not(.playable) .session-title {
  color: var(--text-muted);
}

.session-info {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
}

.session-title {
  margin-bottom: 2px;
  font-size: 14px;
  font-weight: 600;
  color: var(--text-primary);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.session-meta {
  display: flex;
  gap: 12px;
  min-width: 0;
  font-size: 12px;
  color: var(--text-secondary);
  overflow: hidden;
}

.session-meta span {
  white-space: nowrap;
}

.session-time {
  font-weight: 500;
  font-variant-numeric: tabular-nums;
}

.session-teacher {
  color: var(--text-muted);
}

.session-status {
  flex-shrink: 0;
  padding: 2px 6px;
  border-radius: 3px;
  font-size: 10px;
  font-weight: 600;
  text-transform: uppercase;
  background-color: var(--bg-page-alt);
  color: var(--text-secondary);
}

/* Row actions: the status, then the Recorded sessions page's [verb target] chip. */
.session-actions {
  display: flex;
  justify-content: flex-end;
  align-items: center;
  gap: 6px;
  flex-shrink: 0;
}

/* A little more air between the status and the chips than between the chips. */
.session-actions .session-status {
  margin-right: 4px;
}

.action-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  height: 28px;
  min-width: 28px;
  padding: 0;
  border: none;
  border-radius: 0;
  background-color: transparent;
  color: var(--text-muted);
  cursor: pointer;
  transition: background-color 0.15s, color 0.15s;
}

.action-btn:hover:not(:disabled) {
  background-color: var(--bg-hover);
  color: var(--text-primary);
}

.action-btn:disabled {
  cursor: default;
  opacity: 0.45;
}

.action-pair {
  gap: 4px;
  padding: 0 7px;
  border: 1px solid var(--border-color);
  border-radius: 6px;
  background-color: var(--bg-surface);
}

.status-live {
  background-color: var(--success-bg);
  color: var(--success);
}

.status-upcoming {
  background-color: var(--warning-bg);
  color: var(--warning);
}

/* Measured on the list, since the side panels decide its width, not the window.
   Narrow: the five batch buttons share one two-column grid (the last spans it),
   and each row's status and chips move under its text. */
@container (max-width: 700px) {
  .batch-rows {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }

  .batch-actions {
    display: contents;
  }

  .batch-actions:last-child .batch-btn:last-child {
    grid-column: 1 / -1;
  }

  .session-item {
    flex-wrap: wrap;
    row-gap: 8px;
  }

  /* Lined up with the text: past the 22px icon and its 12px gap. */
  .session-actions {
    box-sizing: border-box;
    flex-basis: 100%;
    min-width: 0;
    row-gap: 6px;
    flex-wrap: wrap;
    justify-content: flex-start;
    padding-left: 34px;
  }
}
</style>
