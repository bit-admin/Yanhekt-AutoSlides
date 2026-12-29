<template>
  <div class="titlebar" :class="{ 'is-macos': isMacOS }" :style="reserveStyle">
    <!-- Leading cluster: traffic lights (macOS) / menu bar (Win-Linux) + the
         left-panel collapse toggle. Measured (leadRef) to publish --lead-reserve
         so the absolutely-positioned tab strip never slides under it when the
         sidebar collapses. -->
    <div ref="leadRef" class="titlebar-lead">
      <!-- macOS traffic lights space -->
      <div v-if="isMacOS" class="traffic-lights-space"></div>

      <!-- Menu bar for non-macOS platforms -->
      <div v-if="!isMacOS" class="menu-bar" @keydown="onMenuKeydown">
      <div class="menu-item" role="button" tabindex="0" aria-haspopup="true" :aria-expanded="showFileMenu" @click="toggleFileMenu" ref="fileMenuTrigger">
        {{ $t('titlebar.file') }}
        <div v-if="showFileMenu" class="dropdown-menu" @click.stop>
          <div class="menu-option" role="menuitem" tabindex="0" @click="showAbout">{{ $t('titlebar.aboutAutoSlides') }}</div>
          <div class="menu-separator"></div>
          <div class="menu-option" role="menuitem" tabindex="0" @click="openSettings">{{ $t('titlebar.settings') }} <span class="shortcut">Ctrl+,</span></div>
          <div class="menu-separator"></div>
          <div class="menu-option disabled" role="menuitem" aria-disabled="true">{{ $t('titlebar.new') }} <span class="shortcut">Ctrl+N</span></div>
          <div class="menu-option disabled" role="menuitem" aria-disabled="true">{{ $t('titlebar.open') }} <span class="shortcut">Ctrl+O</span></div>
          <div class="menu-separator"></div>
          <div class="menu-option" role="menuitem" tabindex="0" @click="closeWindow">{{ $t('titlebar.close') }}</div>
        </div>
      </div>

      <div class="menu-item" role="button" tabindex="0" aria-haspopup="true" :aria-expanded="showEditMenu" @click="toggleEditMenu" ref="editMenuTrigger">
        {{ $t('titlebar.edit') }}
        <div v-if="showEditMenu" class="dropdown-menu" @click.stop>
          <div class="menu-option" role="menuitem" tabindex="0" @click="executeEdit('undo')">{{ $t('titlebar.undo') }} <span class="shortcut">Ctrl+Z</span></div>
          <div class="menu-option" role="menuitem" tabindex="0" @click="executeEdit('redo')">{{ $t('titlebar.redo') }} <span class="shortcut">Ctrl+Y</span></div>
          <div class="menu-separator"></div>
          <div class="menu-option" role="menuitem" tabindex="0" @click="executeEdit('cut')">{{ $t('titlebar.cut') }} <span class="shortcut">Ctrl+X</span></div>
          <div class="menu-option" role="menuitem" tabindex="0" @click="executeEdit('copy')">{{ $t('titlebar.copy') }} <span class="shortcut">Ctrl+C</span></div>
          <div class="menu-option" role="menuitem" tabindex="0" @click="executeEdit('paste')">{{ $t('titlebar.paste') }} <span class="shortcut">Ctrl+V</span></div>
          <div class="menu-option" role="menuitem" tabindex="0" @click="executeEdit('selectAll')">{{ $t('titlebar.selectAll') }} <span class="shortcut">Ctrl+A</span></div>
        </div>
      </div>

      <div class="menu-item" role="button" tabindex="0" aria-haspopup="true" :aria-expanded="showViewMenu" @click="toggleViewMenu" ref="viewMenuTrigger">
        {{ $t('titlebar.view') }}
        <div v-if="showViewMenu" class="dropdown-menu" @click.stop>
          <div class="menu-option" role="menuitem" tabindex="0" @click="menuReload">{{ $t('titlebar.reload') }} <span class="shortcut">Ctrl+R</span></div>
          <div class="menu-option" role="menuitem" tabindex="0" @click="menuForceReload">{{ $t('titlebar.forceReload') }} <span class="shortcut">Ctrl+Shift+R</span></div>
          <div class="menu-option" role="menuitem" tabindex="0" @click="menuToggleDevTools">{{ $t('titlebar.toggleDevTools') }} <span class="shortcut">F12</span></div>
          <div class="menu-separator"></div>
          <div class="menu-option" role="menuitem" tabindex="0" @click="menuResetZoom">{{ $t('titlebar.resetZoom') }} <span class="shortcut">Ctrl+0</span></div>
          <div class="menu-option" role="menuitem" tabindex="0" @click="menuZoomIn">{{ $t('titlebar.zoomIn') }} <span class="shortcut">Ctrl++</span></div>
          <div class="menu-option" role="menuitem" tabindex="0" @click="menuZoomOut">{{ $t('titlebar.zoomOut') }} <span class="shortcut">Ctrl+-</span></div>
          <div class="menu-separator"></div>
          <div class="menu-option" role="menuitem" tabindex="0" @click="menuToggleFullscreen">{{ $t('titlebar.toggleFullscreen') }} <span class="shortcut">F11</span></div>
        </div>
      </div>

      <div class="menu-item" role="button" tabindex="0" aria-haspopup="true" :aria-expanded="showHelpMenu" @click="toggleHelpMenu" ref="helpMenuTrigger">
        {{ $t('titlebar.help') }}
        <div v-if="showHelpMenu" class="dropdown-menu" @click.stop>
          <div class="menu-option menu-option--submenu" role="menuitem" tabindex="0" aria-haspopup="true">
            <span>{{ $t('titlebar.autoslides') }}</span>
            <svg class="menu-option-chevron" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <polyline points="9 18 15 12 9 6" />
            </svg>
            <div class="dropdown-menu dropdown-submenu">
              <div class="menu-option" role="menuitem" tabindex="0" @click="openGitHub">{{ $t('titlebar.visitGitHub') }}</div>
              <div class="menu-option" role="menuitem" tabindex="0" @click="openDocumentation">{{ $t('titlebar.documentation') }}</div>
              <div class="menu-option" role="menuitem" tabindex="0" @click="openOfficialWebsite">{{ $t('titlebar.itCenterSoftware') }}</div>
              <div class="menu-option" role="menuitem" tabindex="0" @click="openAutoSlidesWeb">{{ $t('titlebar.openAutoSlidesWeb') }}</div>
              <div class="menu-option" role="menuitem" tabindex="0" @click="openPublicIndex">{{ $t('titlebar.publicIndex') }}</div>
            </div>
          </div>
          <div class="menu-option" role="menuitem" tabindex="0" @click="openYanhekt">{{ $t('titlebar.openYanhekt') }}</div>
          <div class="menu-separator"></div>
          <div class="menu-option" role="menuitem" tabindex="0" @click="checkForUpdates">{{ $t('titlebar.checkForUpdates') }}</div>
          <div class="menu-separator"></div>
          <div class="menu-option" role="menuitem" tabindex="0" @click="openTermsAndConditions">{{ $t('titlebar.termsAndConditions') }}</div>
        </div>
      </div>
      </div>

      <!-- Left-panel collapse toggle. On macOS it sits right after the traffic
           lights (Safari idiom). On Win-Linux it moves into the center drag band
           instead (see the tab strip below), so it's not crammed against the
           menu bar. -->
      <button
        v-if="isMacOS"
        class="panel-toggle panel-toggle--lead"
        :class="{ active: layoutStore.leftCollapsed }"
        @click="toggleLeftPanel"
        :title="$t('titlebar.toggleLeftPanel')"
      >
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
          <rect x="3" y="4" width="18" height="16" rx="2"/>
          <line x1="9" y1="4" x2="9" y2="20"/>
        </svg>
      </button>
    </div>

    <!-- Drag area -->
    <div class="titlebar-drag-region"></div>

    <!-- Tab strip — Info tab + one chip per open playback tab. Sits over the
         main-content segment (left panel edge → right panel edge). The strip
         background stays draggable; chips opt out. Hidden during browser login.
         Tabs that don't fit collapse into a "···" overflow dropdown rather than
         scrolling horizontally. -->
    <div v-if="!isBrowserLoginActive" ref="stripRef" class="tab-strip">
      <!-- Non-macOS: left-panel toggle at the leading edge of the center drag
           band (the macOS variant lives next to the traffic lights instead). -->
      <button
        v-if="!isMacOS"
        class="panel-toggle panel-toggle--center"
        :class="{ active: layoutStore.leftCollapsed }"
        @click="toggleLeftPanel"
        :title="$t('titlebar.toggleLeftPanel')"
      >
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
          <rect x="3" y="4" width="18" height="16" rx="2"/>
          <line x1="9" y1="4" x2="9" y2="20"/>
        </svg>
      </button>
      <button
        ref="infoRef"
        :class="['tab-chip', 'tab-chip--info', { active: tabStore.state.activeTabId === null }]"
        @click="tabStore.activateTab(null)"
        :title="infoTabLabel"
      >
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round">
          <circle cx="12" cy="12" r="10"/>
          <line x1="12" y1="11" x2="12" y2="16"/>
          <line x1="12" y1="8" x2="12.01" y2="8"/>
        </svg>
        <span class="tab-chip-label">{{ infoTabLabel }}</span>
      </button>
      <!-- Open and Close are sibling buttons; Open's hit area fills the chip. -->
      <div
        v-for="tab in visibleTabs"
        :key="tab.id"
        :class="['tab-chip', 'tab-chip--split', { active: tabStore.state.activeTabId === tab.id }]"
        @keydown.delete.prevent="closeChip(tab)"
      >
        <button
          type="button"
          class="tab-chip-main"
          @click="tabStore.activateTab(tab.id)"
          :title="tab.title"
          :aria-label="tab.title"
          :aria-keyshortcuts="isTabClosable(tab) ? 'Delete' : undefined"
          :aria-current="tabStore.state.activeTabId === tab.id ? 'page' : undefined"
        >
          <span :class="['tab-chip-dot', `mode-${tab.mode}`]"></span>
          <span class="tab-chip-label">{{ tab.title }}</span>
        </button>
        <button
          type="button"
          :class="['tab-chip-close', { disabled: !isTabClosable(tab) }]"
          :disabled="!isTabClosable(tab)"
          @click="closeChip(tab, $event)"
          :title="isTabClosable(tab) ? $t('tabs.close') : $t('tabs.closeDisabledTask')"
          :aria-label="`${isTabClosable(tab) ? $t('tabs.close') : $t('tabs.closeDisabledTask')}: ${tab.title}`"
        >×</button>
      </div>

      <!-- Overflow: tabs that don't fit live in a dropdown opened by this chip.
           The menu is teleported to <body> so it escapes the strip's
           overflow:hidden clip; positioned with fixed coords from the button. -->
      <div v-if="overflowTabs.length" class="tab-overflow">
        <button
          ref="overflowBtnRef"
          :class="['tab-chip', 'tab-overflow-btn', { active: overflowHasActive }]"
          @click.stop="toggleOverflow"
          :title="$t('tabs.moreTabs')"
        >
          <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor">
            <circle cx="5" cy="12" r="2"/>
            <circle cx="12" cy="12" r="2"/>
            <circle cx="19" cy="12" r="2"/>
          </svg>
          <span class="tab-overflow-count">{{ overflowTabs.length }}</span>
        </button>
      </div>

      <!-- Non-macOS: right-panel toggle pushed to the trailing edge of the
           center drag band (margin-left:auto). macOS keeps it at the far right. -->
      <button
        v-if="!isMacOS && !isFullWidthPage"
        class="panel-toggle panel-toggle--center panel-toggle--center-trail"
        :class="{ active: layoutStore.rightCollapsed }"
        @click="toggleRightPanel"
        :title="$t('titlebar.toggleRightPanel')"
      >
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
          <rect x="3" y="4" width="18" height="16" rx="2"/>
          <line x1="15" y1="4" x2="15" y2="20"/>
        </svg>
      </button>
    </div>

    <Teleport to="body">
      <div
        v-if="showOverflow && overflowTabs.length"
        class="tab-overflow-menu custom-scrollbar"
        :style="overflowMenuStyle"
        @click.stop
      >
        <div
          v-for="tab in overflowTabs"
          :key="tab.id"
          :class="['tab-overflow-item', { active: tabStore.state.activeTabId === tab.id }]"
          @keydown.delete.prevent="closeChip(tab)"
        >
          <button
            type="button"
            class="tab-chip-main"
            @click="selectOverflowTab(tab.id)"
            :title="tab.title"
            :aria-label="tab.title"
            :aria-keyshortcuts="isTabClosable(tab) ? 'Delete' : undefined"
          >
            <span :class="['tab-chip-dot', `mode-${tab.mode}`]"></span>
            <span class="tab-overflow-item-label">{{ tab.title }}</span>
          </button>
          <button
            type="button"
            :class="['tab-chip-close', { disabled: !isTabClosable(tab) }]"
            :disabled="!isTabClosable(tab)"
            @click="closeChip(tab, $event)"
            :title="isTabClosable(tab) ? $t('tabs.close') : $t('tabs.closeDisabledTask')"
            :aria-label="`${isTabClosable(tab) ? $t('tabs.close') : $t('tabs.closeDisabledTask')}: ${tab.title}`"
          >×</button>
        </div>
      </div>
    </Teleport>

    <!-- Right-panel view switcher (Task / Download / Notes), hosted in the title
         bar above the right panel. Hidden during full-screen browser login and on
         full-width Workspace pages (no right panel to switch). When the labels
         don't fit (narrow panel, or Win-Linux window controls eating the width)
         tabs drop to icon-only — see switcherMode. -->
    <div
      v-if="!isBrowserLoginActive && !isFullWidthPage"
      ref="switcherRef"
      class="view-switcher"
    >
      <button
        :class="['view-tab', { active: rightPanelStore.currentTab === 'task', 'icon-only': iconOnly('task') }]"
        :title="iconOnly('task') ? $t('navigation.task') : undefined"
        :aria-label="$t('navigation.task')"
        @click="setRightPanelTab('task')"
      >
        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
          <path d="M9 11l3 3 8-8"/>
          <path d="M21 12c0 4.97-4.03 9-9 9s-9-4.03-9-9 4.03-9 9-9c1.66 0 3.22.45 4.56 1.24"/>
        </svg>
        <span v-if="!iconOnly('task')">{{ $t('navigation.task') }}</span>
      </button>
      <button
        :class="['view-tab', { active: rightPanelStore.currentTab === 'download', 'icon-only': iconOnly('download') }]"
        :title="iconOnly('download') ? $t('navigation.download') : undefined"
        :aria-label="$t('navigation.download')"
        @click="setRightPanelTab('download')"
      >
        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
          <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/>
          <polyline points="7,10 12,15 17,10"/>
          <line x1="12" y1="15" x2="12" y2="3"/>
        </svg>
        <span v-if="!iconOnly('download')">{{ $t('navigation.download') }}</span>
      </button>
      <!-- AI gives its place to Notes: there is no room for four. -->
      <button
        v-if="aiTabAvailable"
        :class="['view-tab', { active: rightPanelStore.currentTab === 'ai', 'icon-only': iconOnly('ai') }]"
        :title="iconOnly('ai') ? $t('navigation.ai') : undefined"
        :aria-label="$t('navigation.ai')"
        @click="setRightPanelTab('ai')"
      >
        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
          <path d="M11 4l1.9 5.1L18 11l-5.1 1.9L11 18l-1.9-5.1L4 11l5.1-1.9z"/>
          <path d="M19 16v5M16.5 18.5h5"/>
        </svg>
        <span v-if="!iconOnly('ai')">{{ $t('navigation.ai') }}</span>
      </button>
      <!-- Notes: only while watching a playback tab with watch-sync enabled. -->
      <button
        v-if="watchNotesStore.notesTabAvailable.value"
        :class="['view-tab', { active: rightPanelStore.currentTab === 'notes', 'icon-only': iconOnly('notes') }]"
        :title="iconOnly('notes') ? $t('navigation.notes') : undefined"
        :aria-label="$t('navigation.notes')"
        @click="setRightPanelTab('notes')"
      >
        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
          <path d="M12 20h9"/>
          <path d="M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4z"/>
        </svg>
        <span v-if="!iconOnly('notes')">{{ $t('navigation.notes') }}</span>
      </button>
    </div>
    <!-- Hidden labelled copy of the switcher tabs, measured by fitSwitcher. -->
    <div
      v-if="!isBrowserLoginActive && !isFullWidthPage"
      ref="switcherGhostRef"
      class="view-switcher-ghost"
      aria-hidden="true"
    >
      <span
        v-for="tab in (['task', 'download', 'ai', 'notes'] as const)"
        :key="tab"
        class="view-tab active"
        :data-tab="tab"
      >
        <svg width="15" height="15" viewBox="0 0 24 24"></svg>
        {{ $t(`navigation.${tab}`) }}
      </span>
    </div>

    <!-- Trailing cluster: right-panel collapse toggle + (non-macOS) window
         controls. Measured (trailRef) to publish --trail-reserve so the tab
         strip and view switcher stay clear of it. On macOS this is just the
         toggle at the far right; on Win-Linux the toggle sits left of min/max/
         close. -->
    <div ref="trailRef" class="titlebar-trail">
      <!-- Right-panel collapse toggle. macOS only here (far right); on Win-Linux
           it lives at the right edge of the center drag band (see the tab
           strip). -->
      <button
        v-if="isMacOS && !isFullWidthPage"
        class="panel-toggle panel-toggle--trail"
        :class="{ active: layoutStore.rightCollapsed }"
        @click="toggleRightPanel"
        :title="$t('titlebar.toggleRightPanel')"
      >
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
          <rect x="3" y="4" width="18" height="16" rx="2"/>
          <line x1="15" y1="4" x2="15" y2="20"/>
        </svg>
      </button>

      <!-- Window controls for non-macOS -->
      <div v-if="!isMacOS" class="window-controls">
        <button class="control-button minimize" @click="minimizeWindow" :title="$t('titlebar.minimize')" :aria-label="$t('titlebar.minimize')">
          <svg width="12" height="12" viewBox="0 0 12 12">
            <rect x="2" y="5" width="8" height="2" fill="currentColor"/>
          </svg>
        </button>
        <button class="control-button maximize" @click="maximizeWindow" :title="$t(windowMaximized ? 'titlebar.restoreWindow' : 'titlebar.maximize')" :aria-label="$t(windowMaximized ? 'titlebar.restoreWindow' : 'titlebar.maximize')">
          <svg width="12" height="12" viewBox="0 0 12 12">
            <rect x="2" y="2" width="8" height="8" stroke="currentColor" stroke-width="1" fill="none"/>
          </svg>
        </button>
        <button class="control-button close" @click="closeWindow" :title="$t('titlebar.close')" :aria-label="$t('titlebar.close')">
          <svg width="12" height="12" viewBox="0 0 12 12">
            <path d="M2 2 L10 10 M10 2 L2 10" stroke="currentColor" stroke-width="1.5"/>
          </svg>
        </button>
      </div>
    </div>

    <UpdateManager ref="updateManager" />
  </div>
</template>

<script setup lang="ts">
import { GITHUB_REPO_URL, INDEX_ORIGIN, APPS_URL, DOCS_URL, SUPPORT_EMAIL } from '@common/serviceUrls';
import { createLogger } from '@shared/utils/logger';
const log = createLogger('TitleBar');
import { ref, computed, watch, nextTick, onMounted, onUnmounted } from 'vue';
import { useI18n } from 'vue-i18n';
import { isPlaybackTabClosable } from '@features/video/tabClosable';
import UpdateManager from './UpdateManager.vue';
import { rightPanelStore, setRightPanelTab } from '@shared/services/rightPanelStore';
import { watchNotesStore } from '@features/cloudNotes/watchNotesStore';
import { isDemoMode } from '@shared/services/runtimeEnv';
import { layoutStore, toggleLeftPanel, toggleRightPanel } from '@shared/services/layoutStore';
import { tabStore, type PlaybackTab } from '@features/course/tabStore';
import { navigationStore } from '@features/course/navigationStore';
import { useAuth } from '@features/platform/useAuth';
import { tokenManager } from '@shared/services/authService';
import { taskQueueState } from '@shared/services/taskQueueService';

const { t: $t, locale } = useI18n();

// Workspace and Tools pages use the full content area, so the right-panel
// view switcher and collapse controls are hidden.
const { isFullWidthPage } = navigationStore;

// The Info tab chip is renamed to match the page it shows: Home / Search / Live,
// Recorded → Sessions once a course's sessions list is open, plus Workspace pages.
const infoTabLabel = computed(() => {
  switch (navigationStore.activeNav.value) {
    case 'home':
      return $t('tabs.home');
    case 'search':
      return $t('tabs.search');
    case 'playlist':
      return $t('tabs.playlist');
    case 'live':
      return $t('tabs.live');
    case 'recorded':
      return navigationStore.recordedOnSessions.value
        ? $t('tabs.sessions')
        : $t('tabs.recorded');
    case 'yanhe2-calendar':
      return $t('tabs.yanhe2Calendar');
    case 'yanhe2-curriculum':
      return navigationStore.yanhe2OnSessions.value
        ? $t('tabs.sessions')
        : $t('tabs.yanhe2Curriculum');
    case 'slides-review':
      return $t('tabs.slidesReview');
    case 'lectures':
      return $t('tabs.lectures');
    case 'settings':
      return $t('tabs.settings');
    case 'developer':
      return $t('tabs.developer');
    case 'webcapture':
      return $t('tools.tabWebCapture');
    case 'yuketang':
      return $t('tools.tabYuketang');
    default:
      return $t('tabs.info');
  }
});

// A task tab can't be closed while its task is in progress — mirrors the
// disabled Back button inside the PlaybackPage. Manual tabs are always closable.
const isTabClosable = (tab: PlaybackTab): boolean => isPlaybackTabClosable(tab);

// Module-singleton ref: stays in sync with the App-level browser-login state.
const { isBrowserLoginActive } = useAuth();

// --- Right-panel view switcher fit -----------------------------------------
// The switcher shares the right panel's width with the trailing cluster, which
// on Win-Linux includes 138px of window controls — at the default 340px panel
// "Task / Download / Notes" no longer fit and overflow:hidden silently clipped
// Notes. Step down until the row fits: full labels → only the active tab keeps
// its label → icons only. The fit is pure arithmetic over widths read from a
// hidden copy of the labelled tabs (.view-switcher-ghost), so the visible row
// only re-renders when the mode actually changes — no trial renders to flash.
type SwitcherMode = 'full' | 'active' | 'icons';
type SwitcherTab = 'task' | 'download' | 'ai' | 'notes';
const SWITCHER_PADDING = 16; // .view-switcher padding 0 8px
const SWITCHER_GAP = 2;      // .view-switcher gap
const ICON_TAB_WIDTH = 29;   // .view-tab.icon-only: 15px icon + 2 × 7px
// Demo mode has no command socket for the agent to use.
const aiTabAvailable = computed(() => !watchNotesStore.notesTabAvailable.value && !isDemoMode());
const switcherRef = ref<HTMLElement | null>(null);
const switcherGhostRef = ref<HTMLElement | null>(null);
const switcherMode = ref<SwitcherMode>('full');
let switcherObserver: ResizeObserver | null = null;

const iconOnly = (tab: SwitcherTab) =>
  switcherMode.value === 'icons' || (switcherMode.value === 'active' && rightPanelStore.currentTab !== tab);

const fitSwitcher = () => {
  const el = switcherRef.value;
  const ghost = switcherGhostRef.value;
  if (!el || !ghost) return;
  const tabs: SwitcherTab[] = ['task', 'download'];
  if (watchNotesStore.notesTabAvailable.value) tabs.push('notes');
  else if (aiTabAvailable.value) tabs.push('ai');
  const labelled = (tab: SwitcherTab) =>
    ghost.querySelector<HTMLElement>(`[data-tab="${tab}"]`)?.offsetWidth ?? 0;
  const available = el.clientWidth - SWITCHER_PADDING - SWITCHER_GAP * (tabs.length - 1);
  const full = tabs.reduce((sum, tab) => sum + labelled(tab), 0);
  const active = tabs.reduce(
    (sum, tab) => sum + (tab === rightPanelStore.currentTab ? labelled(tab) : ICON_TAB_WIDTH),
    0,
  );
  switcherMode.value = full <= available ? 'full' : active <= available ? 'active' : 'icons';
};

watch(switcherRef, (el) => {
  switcherObserver?.disconnect();
  switcherObserver = null;
  if (!el) return;
  switcherObserver = new ResizeObserver(() => fitSwitcher());
  switcherObserver.observe(el);
});

// Content changes don't resize the (absolutely positioned) switcher itself; wait
// for the ghost to re-render (locale) before reading it.
watch(
  () => [rightPanelStore.currentTab, watchNotesStore.notesTabAvailable.value, locale.value],
  () => nextTick(fitSwitcher),
);

// --- Tab overflow ("···" dropdown) ---------------------------------------
// Rather than scrolling the strip horizontally, tabs that don't fit collapse
// into a dropdown. We size the visible run from the strip's measured width
// using a fixed per-tab slot (deterministic — no per-chip measurement pass).
const stripRef = ref<HTMLElement | null>(null);
const infoRef = ref<HTMLElement | null>(null);
const overflowBtnRef = ref<HTMLElement | null>(null);

// --- Leading/trailing reserve (collapse-toggle clearance) -----------------
// The tab strip and view switcher are absolutely positioned off
// --left/right-panel-width. When a panel collapses those vars go to 0 and the
// strips would slide under the traffic lights / menu bar / toggles / window
// controls. We measure the actual leading & trailing control clusters and
// publish their widths as --lead-reserve / --trail-reserve; the strip anchors
// clamp to them via max(). Measured (not hard-coded) so locale-width menu bars
// and the macOS-vs-Windows trailing difference are handled automatically.
const leadRef = ref<HTMLElement | null>(null);
const trailRef = ref<HTMLElement | null>(null);
const reserveStyle = ref<Record<string, string>>({});
let reserveObserver: ResizeObserver | null = null;

const measureReserves = () => {
  reserveStyle.value = {
    '--lead-reserve': `${leadRef.value?.offsetWidth ?? 0}px`,
    '--trail-reserve': `${trailRef.value?.offsetWidth ?? 0}px`,
  };
};
const visibleCount = ref<number>(Number.POSITIVE_INFINITY);
const showOverflow = ref(false);
const overflowMenuStyle = ref<Record<string, string>>({});

const TAB_SLOT = 220;      // matches .tab-chip max-width
const OVERFLOW_SLOT = 56;  // the "···" button
const GAP = 4;             // .tab-strip gap
const CENTER_TOGGLE_SLOT = 36; // .panel-toggle width + margins (non-macOS in-strip toggles)

const visibleTabs = computed(() => tabStore.state.tabs.slice(0, visibleCount.value));
const overflowTabs = computed(() => tabStore.state.tabs.slice(visibleCount.value));
const overflowHasActive = computed(() =>
  overflowTabs.value.some(tab => tab.id === tabStore.state.activeTabId)
);

const recomputeTabs = () => {
  const strip = stripRef.value;
  const total = tabStore.state.tabs.length;
  if (!strip || total === 0) {
    visibleCount.value = total;
    return;
  }
  const styles = getComputedStyle(strip);
  const padding = parseFloat(styles.paddingLeft || '0') + parseFloat(styles.paddingRight || '0');
  const infoW = infoRef.value?.offsetWidth ?? 0;
  // On non-macOS the strip also hosts the two collapse toggles (left edge +
  // right edge); reserve their slots so tabs never overlap them.
  const centerToggles = isMacOS.value ? 0 : 2 * (CENTER_TOGGLE_SLOT + GAP);
  const available = strip.clientWidth - padding - infoW - GAP - centerToggles;
  const perTab = TAB_SLOT + GAP;

  let fit = Math.floor(available / perTab);
  if (fit >= total) {
    visibleCount.value = total;
    return;
  }
  // Need the overflow chip — reserve its slot, then refit the remainder.
  const availForTabs = available - OVERFLOW_SLOT - GAP;
  visibleCount.value = Math.max(0, Math.floor(availForTabs / perTab));

  // Keep an open menu pinned to the (possibly moved) button.
  if (showOverflow.value) nextTick(positionOverflowMenu);
};

// The menu lives in a Teleport to <body>; anchor it under the "···" button
// using fixed coordinates (right-aligned to the button's right edge).
const positionOverflowMenu = () => {
  const btn = overflowBtnRef.value;
  if (!btn) return;
  const rect = btn.getBoundingClientRect();
  overflowMenuStyle.value = {
    top: `${rect.bottom + 4}px`,
    right: `${Math.max(8, window.innerWidth - rect.right)}px`
  };
};

const toggleOverflow = () => {
  showOverflow.value = !showOverflow.value;
  if (showOverflow.value) nextTick(positionOverflowMenu);
};

const selectOverflowTab = (id: string) => {
  tabStore.activateTab(id);
  showOverflow.value = false;
};

/** A keyboard close leaves focus on the tab now showing, not on nothing. */
const closeChip = async (tab: PlaybackTab, click?: MouseEvent) => {
  if (!isTabClosable(tab)) return;
  tabStore.closeTab(tab.id);
  if (click && click.detail > 0) return;
  await nextTick();
  const active = infoRef.value?.parentElement?.querySelector<HTMLElement>('.tab-chip.active .tab-chip-main');
  (active ?? infoRef.value)?.focus();
};

let stripObserver: ResizeObserver | null = null;

// Recompute whenever the tab set changes (after the DOM settles).
watch(
  () => tabStore.state.tabs.length,
  () => nextTick(recomputeTabs)
);

// Close the dropdown if it empties out.
watch(overflowTabs, (tabs) => {
  if (tabs.length === 0) showOverflow.value = false;
});

const attachStripObserver = () => {
  stripObserver?.disconnect();
  stripObserver = null;
  if (!stripRef.value) return;
  stripObserver = new ResizeObserver(() => recomputeTabs());
  stripObserver.observe(stripRef.value);
  recomputeTabs();
};

// The strip only exists while not in full-screen browser login; (re)bind the
// observer to the fresh element whenever it mounts.
watch(isBrowserLoginActive, (active) => {
  if (active) {
    stripObserver?.disconnect();
    stripObserver = null;
  } else {
    nextTick(attachStripObserver);
  }
});

const isMacOS = ref(false);

// Menu state
const showFileMenu = ref(false);
const showEditMenu = ref(false);
const showViewMenu = ref(false);
const showHelpMenu = ref(false);

// Menu refs
const fileMenuTrigger = ref<HTMLElement>();
const editMenuTrigger = ref<HTMLElement>();
const viewMenuTrigger = ref<HTMLElement>();
const helpMenuTrigger = ref<HTMLElement>();

// Reference to the extracted UpdateManager — exposes checkForUpdates() / autoCheckForUpdates()
const updateManager = ref<InstanceType<typeof UpdateManager> | null>(null);

let stopMaximizedListener: (() => void) | null = null;

onMounted(() => {
  window.addEventListener('keydown', onSettingsShortcut);
  // Detect platform using userAgent as navigator.platform is deprecated
  isMacOS.value = navigator.userAgent.toLowerCase().includes('mac');
  if (!isMacOS.value) {
    stopMaximizedListener = window.electronAPI.window.onMaximizedChanged(updateMaximizeIcon);
    void window.electronAPI.window.isMaximized().then(updateMaximizeIcon).catch(() => {});
  }

  // Add click listener to close menus when clicking outside
  document.addEventListener('click', handleOutsideClick);

  // Re-fit the visible tab run whenever the strip's width changes (panel
  // resize, window resize, traffic-light reserve, etc.).
  nextTick(attachStripObserver);

  // Measure the leading/trailing control clusters so the strip anchors can
  // clamp to them. Re-measures on locale change (menu-bar width shifts) etc.
  nextTick(() => {
    measureReserves();
    reserveObserver = new ResizeObserver(() => measureReserves());
    if (leadRef.value) reserveObserver.observe(leadRef.value);
    if (trailRef.value) reserveObserver.observe(trailRef.value);
  });
});

onUnmounted(() => {
  stopMaximizedListener?.();
  stopMaximizedListener = null;
  window.removeEventListener('keydown', onSettingsShortcut);
  document.removeEventListener('click', handleOutsideClick);
  stripObserver?.disconnect();
  stripObserver = null;
  reserveObserver?.disconnect();
  reserveObserver = null;
  switcherObserver?.disconnect();
  switcherObserver = null;
});

// Close all menus when clicking outside
const handleOutsideClick = (event: Event) => {
  const target = event.target as HTMLElement;
  if (!target.closest('.menu-item')) {
    closeAllMenus();
  }
  if (!target.closest('.tab-overflow')) {
    showOverflow.value = false;
  }
};

const closeAllMenus = () => {
  showFileMenu.value = false;
  showEditMenu.value = false;
  showViewMenu.value = false;
  showHelpMenu.value = false;
};

// Menu toggle functions
const toggleFileMenu = () => {
  const wasOpen = showFileMenu.value;
  closeAllMenus();
  showFileMenu.value = !wasOpen;
};

const toggleEditMenu = () => {
  const wasOpen = showEditMenu.value;
  closeAllMenus();
  showEditMenu.value = !wasOpen;
};

const toggleViewMenu = () => {
  const wasOpen = showViewMenu.value;
  closeAllMenus();
  showViewMenu.value = !wasOpen;
};

const toggleHelpMenu = () => {
  const wasOpen = showHelpMenu.value;
  closeAllMenus();
  showHelpMenu.value = !wasOpen;
};

// Keyboard for the custom menu bar (Windows and Linux have no native one).
const onMenuKeydown = (event: KeyboardEvent) => {
  const target = event.target as HTMLElement;
  const trigger = target.closest<HTMLElement>('.menu-item');
  if (event.key === 'Escape') {
    if (!showFileMenu.value && !showEditMenu.value && !showViewMenu.value && !showHelpMenu.value) return;
    event.preventDefault();
    closeAllMenus();
    trigger?.focus();
    return;
  }
  if (event.key === 'Enter' || event.key === ' ') {
    if (!target.matches('.menu-item, .menu-option') || target.matches('.menu-option--submenu')) return;
    event.preventDefault();
    target.click();
    if (target.matches('.menu-option')) trigger?.focus();
    return;
  }
  if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
  const options = [...(trigger?.querySelectorAll<HTMLElement>('.menu-option[tabindex="0"]') ?? [])]
    .filter((option) => option.getClientRects().length > 0);
  if (options.length === 0) return;
  event.preventDefault();
  const at = options.indexOf(target);
  const step = event.key === 'ArrowDown' ? 1 : -1;
  options[at === -1 ? 0 : (at + step + options.length) % options.length].focus();
};

// Windows and Linux remove the native menu, so its Ctrl+, lives here.
const onSettingsShortcut = (event: KeyboardEvent) => {
  if (isMacOS.value || !event.ctrlKey || event.shiftKey || event.altKey || event.key !== ',') return;
  event.preventDefault();
  openSettings();
};

// Window control functions for non-macOS platforms
const minimizeWindow = async () => {
  try {
    await window.electronAPI.window.minimize();
  } catch (error) {
    log.error('Failed to minimize window:', error);
  }
};

const maximizeWindow = async () => {
  try {
    const result = await window.electronAPI.window.maximize();
    if (result.success) {
      // Update maximize button icon based on window state
      updateMaximizeIcon(result.isMaximized);
    }
  } catch (error) {
    log.error('Failed to maximize/restore window:', error);
  }
};

const closeWindow = async () => {
  try {
    await window.electronAPI.window.close();
  } catch (error) {
    log.error('Failed to close window:', error);
  }
};

// Update maximize button icon based on window state
const windowMaximized = ref(false);
const updateMaximizeIcon = (isMaximized: boolean) => {
  windowMaximized.value = isMaximized;
};

// Link button handlers
const openGitHub = async () => {
  try {
    await window.electronAPI.shell.openExternal(GITHUB_REPO_URL);
  } catch (error) {
    log.error('Failed to open GitHub repository:', error);
  }
};

const openDocumentation = async () => {
  try {
    await window.electronAPI.shell.openExternal(DOCS_URL);
  } catch (error) {
    log.error('Failed to open Documentation:', error);
  }
};

const openOfficialWebsite = async () => {
  try {
    await window.electronAPI.shell.openExternal(APPS_URL);
  } catch (error) {
    log.error('Failed to open Official Website:', error);
  }
};

const openYanhekt = async () => {
  try {
    const token = tokenManager.getToken();
    // Signed in: open /login with token so the site picks up the session.
    // Signed out: homepage only — no /login?... path.
    const url = token
      ? `https://www.yanhekt.cn/login?token=${encodeURIComponent(token)}&type=Bearer&expired_at=${Math.floor(Date.now() / 1000) + 7 * 24 * 60 * 60}`
      : 'https://www.yanhekt.cn';
    await window.electronAPI.shell.openExternal(url);
  } catch (error) {
    log.error('Failed to open Yanhekt website:', error);
  }
};

const openAutoSlidesWeb = async () => {
  try {
    await window.electronAPI.shell.openAutoSlidesWeb();
  } catch (error) {
    log.error('Failed to open AutoSlides Web:', error);
  }
};

const openPublicIndex = async () => {
  try {
    await window.electronAPI.shell.openExternal(INDEX_ORIGIN);
  } catch (error) {
    log.error('Failed to open Public Index:', error);
  }
};

// Menu action functions
const executeEdit = (action: string) => {
  closeAllMenus();
  document.execCommand(action);
};

const menuReload = async () => {
  closeAllMenus();
  try {
    await window.electronAPI.menu.reload();
  } catch (error) {
    log.error('Failed to reload:', error);
  }
};

const menuForceReload = async () => {
  closeAllMenus();
  try {
    await window.electronAPI.menu.forceReload();
  } catch (error) {
    log.error('Failed to force reload:', error);
  }
};

const menuToggleDevTools = async () => {
  closeAllMenus();
  try {
    await window.electronAPI.menu.toggleDevTools();
  } catch (error) {
    log.error('Failed to toggle dev tools:', error);
  }
};

const menuResetZoom = async () => {
  closeAllMenus();
  try {
    await window.electronAPI.menu.resetZoom();
  } catch (error) {
    log.error('Failed to reset zoom:', error);
  }
};

const menuZoomIn = async () => {
  closeAllMenus();
  try {
    await window.electronAPI.menu.zoomIn();
  } catch (error) {
    log.error('Failed to zoom in:', error);
  }
};

const menuZoomOut = async () => {
  closeAllMenus();
  try {
    await window.electronAPI.menu.zoomOut();
  } catch (error) {
    log.error('Failed to zoom out:', error);
  }
};

const menuToggleFullscreen = async () => {
  closeAllMenus();
  try {
    await window.electronAPI.menu.toggleFullscreen();
  } catch (error) {
    log.error('Failed to toggle fullscreen:', error);
  }
};

const openTermsAndConditions = async () => {
  closeAllMenus();
  try {
    await window.electronAPI.menu.openTermsAndConditions();
  } catch (error) {
    log.error('Failed to open Terms and Conditions:', error);
  }
};

const showAbout = async () => {
  closeAllMenus();
  try {
    const version = (await window.electronAPI.app?.getVersion()) ?? '';
    await window.electronAPI.dialog?.showMessageBox?.({
      type: 'info',
      title: $t('titlebar.aboutTitle'),
      message: $t('titlebar.aboutMessage'),
      detail: $t('titlebar.aboutDetail', { version, email: SUPPORT_EMAIL }),
      buttons: [$t('titlebar.ok')]
    });
  } catch (error) {
    log.error('Failed to show about dialog:', error);
  }
};

// Check for updates — delegates to UpdateManager
const checkForUpdates = () => {
  closeAllMenus();
  updateManager.value?.checkForUpdates();
};

// Open Settings — routed through main so LeftPanel's listener opens the modal
const openSettings = () => {
  closeAllMenus();
  window.electronAPI.menu.openSettings();
};
</script>

<style scoped>
.titlebar {
  display: flex;
  align-items: center;
  height: 36px;
  flex-shrink: 0;
  background: var(--bg-elevated);
  border-bottom: 1px solid var(--border-color);
  user-select: none;
  position: relative;
  z-index: var(--z-titlebar);
}

/* The height is in step with trafficLightPosition in main.ts, which centres the
   traffic lights on this bar; the panel toggles centre here with no nudge. */
.titlebar.is-macos {
  height: 36px;
  background: var(--bg-elevated);
  border-bottom: 1px solid var(--border-color);
}

/* macOS frosted sidebar: the segment above the left panel stays transparent
   so the window vibrancy continues to the top of the window (Apple Music
   style). The background splits at --left-panel-width (set reactively by
   App.vue): glass | 1px vertical hairline | opaque bar. The bottom hairline
   is drawn only over the opaque segment. */
html.platform-darwin .titlebar.is-macos {
  border-bottom: none;
  background:
    linear-gradient(var(--border-color), var(--border-color))
      right bottom / calc(100% - var(--left-panel-width)) 1px no-repeat,
    linear-gradient(to right,
      transparent calc(var(--left-panel-width) - 1px),
      var(--border-color) calc(var(--left-panel-width) - 1px),
      var(--border-color) var(--left-panel-width),
      var(--bg-elevated) var(--left-panel-width))
      left top / 100% 100% no-repeat;
}

/* Demo mode (macOS vibrancy disabled for clean captures): the transparent left
   segment would read as white, so paint it the opaque sidebar gray — same split
   as the non-macOS rule below. */
html.platform-darwin.demo-mode .titlebar.is-macos {
  background:
    linear-gradient(var(--border-color), var(--border-color))
      right bottom / calc(100% - var(--left-panel-width)) 1px no-repeat,
    linear-gradient(to right,
      var(--bg-page-alt) calc(var(--left-panel-width) - 1px),
      var(--border-color) calc(var(--left-panel-width) - 1px),
      var(--border-color) var(--left-panel-width),
      var(--bg-elevated) var(--left-panel-width))
      left top / 100% 100% no-repeat;
}

/* Non-macOS (Windows/Linux): the sidebar's gray surface continues up into the
   left segment of the title bar so the sidebar appears to reach the top of the
   window (the menu bar sits on this gray). Same split mechanism as macOS — the
   only difference is the left segment is opaque --bg-page-alt instead of the
   transparent vibrancy. Split at --left-panel-width (reactive var from App.vue):
   gray | 1px vertical hairline | opaque bar. Bottom hairline spans only the
   opaque right segment so the gray flows seamlessly into the panel below. */
.titlebar:not(.is-macos) {
  border-bottom: none;
  background:
    linear-gradient(var(--border-color), var(--border-color))
      right bottom / calc(100% - var(--left-panel-width)) 1px no-repeat,
    linear-gradient(to right,
      var(--bg-page-alt) calc(var(--left-panel-width) - 1px),
      var(--border-color) calc(var(--left-panel-width) - 1px),
      var(--border-color) var(--left-panel-width),
      var(--bg-elevated) var(--left-panel-width))
      left top / 100% 100% no-repeat;
}

/* macOS traffic lights space - reserve space for red/yellow/green buttons */
.traffic-lights-space {
  width: 78px; /* Standard macOS traffic lights width */
  height: 100%;
  flex-shrink: 0;
}

/* Leading / trailing flex clusters that wrap the platform controls plus the
   collapse toggles. Measured via ResizeObserver to publish the reserve vars. */
.titlebar-lead,
.titlebar-trail {
  display: flex;
  align-items: center;
  height: 100%;
  flex-shrink: 0;
}

/* macOS: nudge the trailing toggle off the right window edge (no window
   controls there to provide spacing). */
.titlebar.is-macos .titlebar-trail {
  padding-right: 6px;
}

/* Panel collapse toggles (sidebar + task panel). */
.panel-toggle {
  -webkit-app-region: no-drag;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 32px;
  height: 26px;
  margin: 0 2px;
  border: none;
  border-radius: 6px;
  background: transparent;
  color: var(--text-muted);
  cursor: pointer;
  flex-shrink: 0;
  transition: background-color 0.15s ease, color 0.15s ease;
}

.panel-toggle:hover {
  background-color: var(--bg-hover);
  color: var(--text-secondary);
}

/* Non-macOS: collapse toggles live inside the center drag band (the tab strip).
   They opt out of dragging and align with the tab chips. */
.panel-toggle--center {
  flex-shrink: 0;
}

/* Push the right-panel toggle to the trailing edge of the strip. */
.panel-toggle--center-trail {
  margin-left: auto;
}

/* Highlight when the matching panel is collapsed. */
.panel-toggle.active {
  color: var(--accent);
}

.panel-toggle svg {
  pointer-events: none;
}

/* Menu bar for non-macOS platforms */
.menu-bar {
  display: flex;
  align-items: center;
  height: 100%;
  padding-left: 8px;
  -webkit-app-region: no-drag;
}

.menu-item {
  position: relative;
  padding: 8px 12px;
  font-size: 13px;
  color: var(--text-primary);
  cursor: pointer;
  user-select: none;
  border-radius: 3px;
  transition: background-color 0.15s ease;
}

.menu-item:hover {
  background-color: var(--hover-tint);
}

.menu-item:active {
  background-color: var(--hover-tint-strong);
}

/* Dropdown menu */
.dropdown-menu {
  position: absolute;
  top: 100%;
  left: 0;
  min-width: 200px;
  background: var(--bg-card);
  border: 1px solid var(--border-color);
  border-radius: 6px;
  box-shadow: 0 4px 12px var(--shadow-md);
  z-index: var(--z-titlebar);
  padding: 4px 0;
  margin-top: 2px;
}

.menu-option {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 8px 16px;
  font-size: 13px;
  color: var(--text-primary);
  cursor: pointer;
  transition: background-color 0.15s ease;
}

.menu-option:hover:not(.disabled) {
  background-color: var(--bg-hover);
  color: var(--text-primary);
}

.menu-option.disabled {
  color: var(--text-muted);
  cursor: not-allowed;
}

.menu-option.disabled:hover {
  background-color: transparent;
  color: var(--text-muted);
}

.menu-separator {
  height: 1px;
  background-color: var(--border-color);
  margin: 4px 0;
}

.shortcut {
  font-size: 11px;
  color: var(--text-secondary);
  margin-left: 20px;
}

.menu-option:hover:not(.disabled) .shortcut {
  color: var(--text-secondary);
}

.menu-option--submenu {
  position: relative;
}

.menu-option-chevron {
  margin-left: 20px;
  flex-shrink: 0;
  color: var(--text-secondary);
}

.menu-option--submenu:hover .menu-option-chevron {
  color: var(--text-primary);
}

.dropdown-submenu {
  display: none;
  top: -4px;
  left: 100%;
  margin-top: 0;
  margin-left: 12px;
}

/* Transparent bridge so hover stays continuous across the 12px gap
   (same spacing as the user-menu flyout). */
.dropdown-submenu::before {
  content: '';
  position: absolute;
  top: 0;
  left: -12px;
  width: 12px;
  height: 100%;
}

.menu-option--submenu:hover .dropdown-submenu,
.menu-option--submenu:focus-within .dropdown-submenu {
  display: block;
}

.menu-item:focus-visible,
.menu-option:focus-visible {
  outline: 2px solid var(--accent);
  outline-offset: -2px;
}

/* Drag region - allows window dragging */
.titlebar-drag-region {
  flex: 1;
  height: 100%;
  -webkit-app-region: drag; /* Enable dragging */
  cursor: grab;
}

.titlebar-drag-region:active {
  cursor: grabbing;
}

/* Tab strip — spans the main-content segment (left panel edge → right panel
   edge), positioned with the reactive panel-width vars from App.vue. The strip
   background stays draggable; individual chips are no-drag so they remain
   clickable (Chrome/Arc pattern). Tabs that don't fit collapse into the "···"
   overflow dropdown (see .tab-overflow) — the strip itself never scrolls. */
.tab-strip {
  position: absolute;
  top: 0;
  bottom: 0;
  /* Clamp to the leading/trailing control clusters so the strip never slides
     under the traffic lights / menu bar / toggles / window controls when a
     panel collapses (panel-width → 0). When expanded the panel width exceeds
     the reserve, so max() is a no-op and layout is unchanged. */
  left: max(var(--left-panel-width), var(--lead-reserve, 0px));
  right: max(var(--right-panel-width), var(--trail-reserve, 0px));
  display: flex;
  align-items: center;
  gap: 4px;
  padding: 0 8px;
  overflow: hidden;
  -webkit-app-region: drag;
}

.tab-chip {
  -webkit-app-region: no-drag;
  display: inline-flex;
  align-items: center;
  gap: 6px;
  height: 26px;
  max-width: 220px;
  padding: 0 6px 0 10px;
  border: none;
  border-radius: 6px;
  background: transparent;
  color: var(--text-secondary);
  font-size: 12px;
  font-weight: 500;
  cursor: pointer;
  flex-shrink: 0;
  transition: background-color 0.15s ease, color 0.15s ease;
}

.tab-chip--info {
  padding: 0 10px;
}

.tab-chip:hover {
  background-color: var(--bg-hover);
  color: var(--text-primary);
}

.tab-chip.active {
  background-color: var(--bg-selected);
  color: var(--text-primary);
  font-weight: 600;
}

.tab-chip svg {
  flex-shrink: 0;
}

.tab-chip-label {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.tab-chip-dot {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  flex-shrink: 0;
}

.tab-chip-dot.mode-live {
  background-color: var(--danger);
}

.tab-chip-dot.mode-recorded {
  background-color: var(--text-muted);
}

.tab-chip--split,
.tab-overflow-item {
  position: relative;
  box-sizing: border-box;
}

.tab-chip-main {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  flex: 1;
  min-width: 0;
  padding: 0;
  border: none;
  background: transparent;
  color: inherit;
  font: inherit;
  text-align: left;
  cursor: pointer;
}

.tab-overflow-item .tab-chip-main {
  gap: 8px;
}

/* The whole chip opens the tab; Close sits above this layer. */
.tab-chip-main::after {
  content: '';
  position: absolute;
  inset: 0;
  border-radius: 6px;
}

.tab-chip-main:focus-visible {
  outline: none;
}

.tab-chip-main:focus-visible::after {
  outline: 2px solid var(--accent);
  outline-offset: -2px;
}

.tab-chip-close {
  position: relative;
  z-index: var(--z-base);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 16px;
  height: 16px;
  padding: 0;
  border: none;
  background: transparent;
  font-family: inherit;
  cursor: pointer;
  border-radius: 4px;
  font-size: 15px;
  line-height: 1;
  color: var(--text-muted);
  flex-shrink: 0;
}

.tab-chip-close:hover {
  background-color: var(--bg-subtle);
  color: var(--text-primary);
}

.tab-chip-close:focus-visible {
  outline: 2px solid var(--accent);
  outline-offset: -1px;
}

/* Task tabs can't be closed while the task is running (mirrors the disabled
   Back button in the PlaybackPage). */
.tab-chip-close.disabled {
  opacity: 0.35;
  cursor: default;
  pointer-events: none;
}

/* Overflow ("···") — collapses tabs that don't fit into a dropdown. */
.tab-overflow {
  position: relative;
  -webkit-app-region: no-drag;
  flex-shrink: 0;
}

.tab-overflow-btn {
  max-width: none;
  padding: 0 8px;
  gap: 4px;
}

.tab-overflow-count {
  font-size: 11px;
  font-weight: 600;
  line-height: 1;
}

/* Teleported to <body>: fixed-positioned via inline top/right from the button.
   z-index sits above the title bar (--z-titlebar) so it's never clipped. */
.tab-overflow-menu {
  position: fixed;
  min-width: 200px;
  max-width: 280px;
  max-height: 320px;
  overflow-y: auto;
  background: var(--bg-card);
  border: 1px solid var(--border-color);
  border-radius: 8px;
  box-shadow: 0 4px 12px var(--shadow-md);
  padding: 4px;
  z-index: var(--z-flyout);
  -webkit-app-region: no-drag;
}

.tab-overflow-item {
  display: flex;
  align-items: center;
  gap: 8px;
  width: 100%;
  height: 30px;
  padding: 0 6px 0 10px;
  border: none;
  border-radius: 6px;
  background: transparent;
  color: var(--text-secondary);
  font-size: 12px;
  font-weight: 500;
  text-align: left;
  cursor: pointer;
  transition: background-color 0.15s ease, color 0.15s ease;
}

.tab-overflow-item:hover {
  background-color: var(--bg-hover);
  color: var(--text-primary);
}

.tab-overflow-item.active {
  background-color: var(--focus-ring);
  color: var(--accent);
}

.tab-overflow-item-label {
  flex: 1;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

/* Right-panel view switcher — compact icon+text tabs left-aligned at the right
   panel's left edge (mirrors how the menu/title sits in the left segment). The
   left edge is pinned via the reactive --right-panel-width var from App.vue;
   absolute positioning keeps it out of the flex flow so the drag region and
   window controls keep their layout. On Windows the right edge is inset by the
   window-controls width so the tabs never overlap min/max/close. */
.view-switcher {
  position: absolute;
  top: 0;
  bottom: 0;
  left: calc(100% - var(--right-panel-width));
  /* Inset by the trailing cluster (right toggle on macOS; right toggle + the
     three window controls on Win-Linux) so the switcher never overlaps them. */
  right: var(--trail-reserve, 0px);
  display: flex;
  align-items: center;
  justify-content: flex-start;
  gap: 2px;
  padding: 0 8px;
  overflow: hidden;
  -webkit-app-region: no-drag;
}

.view-tab {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  height: 26px;
  padding: 0 10px;
  border: none;
  border-radius: 6px;
  background: transparent;
  color: var(--text-secondary);
  font-size: 12px;
  font-weight: 500;
  cursor: pointer;
  /* Colors only: animating padding would visibly tween every fit step. */
  transition: background-color 0.15s ease, color 0.15s ease;
}

.view-tab:hover {
  background-color: var(--bg-hover);
  color: var(--text-primary);
}

/* Active Info or playback tab. */
.view-tab.active {
  background-color: var(--bg-selected);
  color: var(--text-primary);
  font-weight: 600;
}

.view-tab svg {
  flex-shrink: 0;
}

/* Measurement-only copy of the labelled tabs (bold, as if active — the widest
   form). Off-screen, invisible, never interactive. */
.view-switcher-ghost {
  position: absolute;
  top: 0;
  left: 0;
  display: flex;
  visibility: hidden;
  pointer-events: none;
  white-space: nowrap;
}

/* Label dropped to fit (see switcherMode): a square-ish icon button. */
.view-tab.icon-only {
  padding: 0 7px;
}

/* Window controls for non-macOS */
.window-controls {
  display: flex;
  height: 100%;
  -webkit-app-region: no-drag; /* Prevent dragging on controls */
}

.control-button {
  width: 46px;
  height: 100%;
  border: none;
  background: transparent;
  display: flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  color: var(--text-secondary);
  transition: all 0.15s ease;
  position: relative;
}

.control-button:hover {
  background: var(--hover-tint);
}

.control-button:active {
  background: var(--hover-tint-strong);
}

/* Windows 11 style hover effects */
.control-button.minimize:hover {
  background: var(--hover-tint-strong);
}

.control-button.maximize:hover {
  background: var(--hover-tint-strong);
}

.control-button.close:hover {
  background: var(--window-close);
  color: var(--text-on-fill);
}

.control-button.close:active {
  background: var(--window-close-active);
  color: var(--text-on-fill);
}

.control-button svg {
  pointer-events: none;
  transition: transform 0.15s ease;
}

.control-button:active svg {
  transform: scale(0.95);
}


</style>