<template>
  <header class="masthead" :class="{ 'mobile-search-active': showMobileSearch }">
    <!-- Desktop Left / Mobile Brand (hidden when mobile search is active) -->
    <div class="masthead-left" v-show="!showMobileSearch">
      <button
        v-if="!isMobile"
        class="masthead-btn hamburger-btn"
        @click="onHamburger"
        :aria-label="$t('navigation.menu')"
        type="button"
      >
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
          <line x1="3" y1="12" x2="21" y2="12"></line>
          <line x1="3" y1="6" x2="21" y2="6"></line>
          <line x1="3" y1="18" x2="21" y2="18"></line>
        </svg>
      </button>
      <div class="logo-wrap" @click="navigate('home')">
        <!-- YouTube styled play icon customized for slides -->
        <div class="logo-icon-box">
          <FestiveHat v-if="festive && route.name === 'home'" :mode="festive" />
          <svg class="logo-svg" width="30" height="22" viewBox="0 0 30 22" fill="none" xmlns="http://www.w3.org/2000/svg">
            <rect width="30" height="22" rx="5" fill="#FF0000"/>
            <polygon points="12,6 20,11 12,16" fill="white"/>
            <!-- Slide lines underneath for branding -->
            <line x1="6" y1="18" x2="24" y2="18" stroke="white" stroke-width="1.5" stroke-linecap="round"/>
          </svg>
        </div>
        <span class="logo-text">AutoSlides</span>
        <span v-if="edgeCountry" class="logo-country">{{ edgeCountry }}</span>
      </div>
    </div>

    <!-- Mobile Search Back Button -->
    <button
      v-if="showMobileSearch"
      class="masthead-btn back-search-btn"
      type="button"
      @click="showMobileSearch = false"
      :aria-label="$t('navigation.back')"
    >
      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
        <line x1="19" y1="12" x2="5" y2="12"></line>
        <polyline points="12,19 5,12 12,5"></polyline>
      </svg>
    </button>

    <!-- Centered Search Form (Desktop always, Mobile when active) -->
    <div
      class="masthead-middle"
      :class="{ 'mobile-search-open': showMobileSearch }"
      v-show="!isMobile || showMobileSearch"
    >
      <form class="search-form" @submit.prevent="handleSearchSubmit">
        <div class="search-input-wrap">
          <input
            v-model="searchKeyword"
            type="text"
            class="search-input"
            :placeholder="$t('navigation.searchPlaceholder')"
            @focus="handleSidebarFocus"
          />
          <button
            v-if="searchKeyword"
            class="clear-btn"
            type="button"
            @click="clearSearch"
            :aria-label="$t('navigation.clearSearch')"
          >
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
              <line x1="18" y1="6" x2="6" y2="18"></line>
              <line x1="6" y1="6" x2="18" y2="18"></line>
            </svg>
          </button>
        </div>
        <button class="search-btn" type="submit" :aria-label="$t('navigation.search')">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
            <circle cx="11" cy="11" r="8"></circle>
            <line x1="21" y1="21" x2="16.65" y2="16.65"></line>
          </svg>
        </button>
      </form>
    </div>

    <!-- Right column: the greeting centred in the room between the search and
         the controls, then the controls (hidden when mobile search is active). -->
    <div class="masthead-end" v-show="!showMobileSearch">
      <!-- Home only, signed in: a short serif greeting. `lang` gives a
           Japanese or Chinese line its own glyphs. -->
      <span
        v-if="greeting && route.name === 'home' && !isMobile && isLoggedIn"
        class="header-greeting"
        :lang="greeting.lang"
      ><span class="header-greeting-text">{{ greeting.text }}</span></span>

    <!-- Right Controls / Profile -->
    <div class="masthead-right">
      <!-- Mobile Search Trigger Button -->
      <button
        v-if="isMobile"
        class="masthead-btn search-trigger-btn"
        type="button"
        @click="showMobileSearch = true"
        :aria-label="$t('navigation.toggleSearch')"
      >
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
          <circle cx="11" cy="11" r="8"></circle>
          <line x1="21" y1="21" x2="16.65" y2="16.65"></line>
        </svg>
      </button>

      <div v-if="isVerifyingToken" class="auth-loading">
        <div class="loading-spinner"></div>
      </div>
      <div v-else class="auth-wrap">
        <!-- Not Logged In -->
        <button v-if="!isLoggedIn" class="signin-trigger-btn" type="button" @click="goToLogin">
          <span class="signin-icon-wrap">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
              <path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"></path>
              <circle cx="12" cy="7" r="4"></circle>
            </svg>
          </span>
          <span class="signin-text">{{ $t('auth.signIn') }}</span>
        </button>

        <!-- Logged In -->
        <template v-else>
          <!-- Bell Icon / Subscriptions Dropdown -->
          <div ref="bellMenuRef" class="bell-control">
            <button class="bell-btn" type="button" @click="toggleBellMenu" :title="$t('navigation.subscriptions')">
              <svg class="bell-icon" width="20" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                <path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9"/>
                <path d="M13.73 21a2 2 0 0 1-3.46 0"/>
              </svg>
              <span v-if="subscribedCount > 0" class="bell-badge"></span>
            </button>

            <!-- Dropdown popup list -->
            <div v-if="showBellMenu" class="dropdown-menu bell-dropdown custom-scrollbar">
              <div class="bell-dropdown-header">
                <h3>{{ $t('navigation.subscriptions') }}</h3>
              </div>
              <div class="dropdown-divider"></div>
              
              <div v-if="subscribedRecordedCourses.length === 0" class="bell-empty-state">
                <p>{{ $t('sessions.noSubscriptions') }}</p>
              </div>
              <div v-else class="bell-items">
                <button
                  v-for="c in subscribedRecordedCourses"
                  :key="c.id"
                  class="dropdown-item bell-item"
                  type="button"
                  @click="clickSubscribedCourse(c)"
                >
                  <div class="bell-avatar" :style="{ backgroundColor: getAvatarBg(c.title) }">
                    {{ getInitials(courseDisplayTitle(c)) }}
                  </div>
                  <div class="bell-item-info">
                    <span class="bell-item-title" :title="courseDisplayTitle(c)">{{ courseDisplayTitle(c) }}</span>
                    <span v-if="c.instructor" class="bell-item-sub">{{ c.instructor }}</span>
                  </div>
                </button>
              </div>
            </div>
          </div>

          <div ref="userInfoRef" class="user-control">
            <button class="avatar-btn" type="button" @click="toggleUserMenu">
              <span class="user-avatar-circle">{{ userInitial }}</span>
            </button>

          <div v-if="showUserMenu" class="dropdown-menu user-dropdown">
            <div class="user-profile-header">
              <div class="user-identity">
                <div class="user-name">{{ userNickname }}</div>
                <div class="user-id">@{{ userId }}</div>
              </div>
              <PlatformBadges />
            </div>
            <div class="dropdown-divider"></div>
            <!-- The other side: the WebVPN edition from the main site, and back. -->
            <button v-if="otherSide" class="dropdown-item" type="button" @click="openOtherSide">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                <circle cx="12" cy="12" r="10"></circle>
                <line x1="2" y1="12" x2="22" y2="12"></line>
                <path d="M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z"></path>
              </svg>
              <span>{{ $t(webvpnEdition ? 'navigation.leaveWebvpn' : 'navigation.openInWebvpn') }}</span>
            </button>
            <button class="dropdown-item" type="button" @click="openSettings">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                <circle cx="12" cy="12" r="3"></circle>
                <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1 0 2.83 2 2 0 0 1-2.83 0l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-2 2 2 2 0 0 1-2-2v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83 0 2 2 0 0 1 0-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1-2-2 2 2 0 0 1 2-2h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 0-2.83 2 2 0 0 1 2.83 0l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1 1.51V3a2 2 0 0 1 2-2 2 2 0 0 1 2 2v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 0 2 2 0 0 1 0 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 2 2 2 2 0 0 1-2 2h-.09a1.65 1.65 0 0 0-1.51 1z"/>
              </svg>
              <span>{{ $t('settings.settings') }}</span>
            </button>
            <button class="dropdown-item" type="button" @click="openDataControl">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                <ellipse cx="12" cy="5" rx="9" ry="3"></ellipse>
                <path d="M21 12c0 1.66-4 3-9 3s-9-1.34-9-3"></path>
                <path d="M3 5v14c0 1.66 4 3 9 3s9-1.34 9-3V5"></path>
              </svg>
              <span>{{ $t('settings.dataControlSection') }}</span>
            </button>
            <div class="dropdown-divider"></div>
            <button v-if="!yanhe2Session" class="dropdown-item" type="button" @click="signInYanhe2">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                <path d="M15 3h4a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-4" />
                <polyline points="10 17 15 12 10 7" />
                <line x1="15" y1="12" x2="3" y2="12" />
              </svg>
              <span>{{ $t('auth.signInYanhe2') }}</span>
            </button>
            <button class="dropdown-item dropdown-item--danger" type="button" @click="handleSignOut">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"></path>
                <polyline points="16 17 21 12 16 7"></polyline>
                <line x1="21" y1="12" x2="9" y2="12"></line>
              </svg>
              <span>{{ $t('auth.signOut') }}</span>
            </button>
          </div>
        </div>
      </template>
    </div>
  </div>
    </div>

    <FestiveGarland v-if="festive && route.name === 'home'" :mode="festive" />
  </header>
</template>

<script setup lang="ts">
import { computed, defineAsyncComponent, onMounted, onUnmounted, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { navigationStore } from '../stores/navigationStore'
import { authStore } from '../stores/authStore'
import PlatformBadges from './PlatformBadges.vue'
import { useSearchPage } from '../composables/useSearchPage'
import { subscribedRecordedCourses, openSubscribedCourse } from '../composables/subscribedCourses'
import { getAvatarBg, getInitials } from '../composables/courseCover'
import { courseDisplayTitle } from '../i18n/displayNames'
import { pickHeaderGreeting } from '../composables/headerGreeting'
import { festiveMode, specialMode } from '../lib/specialMode'
import { useEdgeCountry } from '../composables/edgeCountry'
import type { SubscribedCourse } from '../composables/subscribedCourses'
import { ownOrigin, webvpnAddress } from '../lib/webvpn/address'
import { openOutsideWebvpn } from '../lib/webvpn/leave'
import { canReachWebvpn } from '../lib/webvpn/reach'

const { navigate, toggleSidebar } = navigationStore

// Picked once per page load, so it does not change while the user is here.
// In a special mode the words are in Home's scene, so there is none here.
const greeting = specialMode() ? null : pickHeaderGreeting(new Date())

// Loaded only on a festive day.
const festive = festiveMode()
const FestiveGarland = defineAsyncComponent(() => import('./special/FestiveGarland.vue'))
const FestiveHat = defineAsyncComponent(() => import('./special/FestiveHat.vue'))

// Region marker beside the logo (mainland China shows HK).
const edgeCountry = useEdgeCountry()

// Desktop-only (hidden on mobile, where the bottom nav takes over): the
// hamburger collapses/expands the sidebar rail.
const onHamburger = () => {
  toggleSidebar()
}
const { keyword: searchKeyword, handleSidebarFocus, executeSearch, submitSearch } = useSearchPage()
const { isLoggedIn, userNickname, userId, isVerifyingToken, yanhe2Session, signOut } = authStore

// User initials
const userInitial = computed(() => {
  const name = userNickname.value.trim()
  return name ? name.charAt(0).toUpperCase() : 'U'
})

const showUserMenu = ref(false)
const userInfoRef = ref<HTMLElement | null>(null)

const showBellMenu = ref(false)
const bellMenuRef = ref<HTMLElement | null>(null)

const toggleBellMenu = () => {
  showBellMenu.value = !showBellMenu.value
}

const closeBellMenu = () => {
  showBellMenu.value = false
}

const clickSubscribedCourse = (course: SubscribedCourse) => {
  closeBellMenu()
  openSubscribedCourse(course)
}

const subscribedCount = computed(() => subscribedRecordedCourses.value.length)

const router = useRouter()
const route = useRoute()
const goToLogin = () => {
  void router.push({ name: 'login', query: { redirect: route.fullPath } })
}

// Responsive state
const showMobileSearch = ref(false)
const isMobile = ref(false)

const checkMobile = () => {
  isMobile.value = window.innerWidth <= 768
  if (!isMobile.value) {
    showMobileSearch.value = false
  }
}

const toggleUserMenu = () => {
  showUserMenu.value = !showUserMenu.value
  if (showUserMenu.value) void checkWebvpn()
}

const closeUserMenu = () => {
  showUserMenu.value = false
}

// The site's root on the other side of WebVPN; '' until known, and then there
// is no row (the demo, or a page without WebCrypto). Worked out ahead, so the
// click itself can open the tab.
const webvpnEdition = __WEBVPN__
const otherSide = ref('')
onMounted(() => {
  if (__DEMO__) return
  const known = __WEBVPN__ ? ownOrigin() : webvpnAddress(`${window.location.origin}/webvpn/`)
  known.then((address) => { otherSide.value = address }, () => undefined)
})
// Asked as the menu opens, so the click has the answer. Until WebVPN is known to
// open, the row leads to /vpn, which asks again and explains a failure.
const webvpnReachable = ref(false)
const checkWebvpn = async () => {
  if (__WEBVPN__ || __DEMO__) return
  webvpnReachable.value = await canReachWebvpn()
}
const openOtherSide = () => {
  closeUserMenu()
  if (__WEBVPN__) openOutsideWebvpn(otherSide.value + route.fullPath)
  else {
    const target = webvpnReachable.value ? otherSide.value : router.resolve({ name: 'webvpn' }).href
    window.open(`${target}#${route.fullPath}`, '_blank', 'noopener')
  }
}

const openSettings = () => {
  closeUserMenu()
  navigate('settings')
}

// A shortcut to the Data Control section of Settings (SettingsPage scrolls to it).
const openDataControl = () => {
  closeUserMenu()
  void router.push({ name: 'settings', hash: '#data-control' })
}

// The login page sees someone is signed in and only adds Yanhe 2.0.
const signInYanhe2 = () => {
  closeUserMenu()
  goToLogin()
}

const handleSignOut = () => {
  closeUserMenu()
  signOut()
}

const handleSearchSubmit = () => {
  void submitSearch()
  showMobileSearch.value = false
}

const clearSearch = () => {
  searchKeyword.value = ''
  executeSearch()
}

const handleDocumentClick = (event: MouseEvent) => {
  const target = event.target as Node | null

  if (showUserMenu.value && userInfoRef.value && target && !userInfoRef.value.contains(target)) {
    closeUserMenu()
  }

  if (showBellMenu.value && bellMenuRef.value && target && !bellMenuRef.value.contains(target)) {
    closeBellMenu()
  }
}

onMounted(() => {
  checkMobile()
  window.addEventListener('resize', checkMobile)
  document.addEventListener('click', handleDocumentClick)
})

onUnmounted(() => {
  window.removeEventListener('resize', checkMobile)
  document.removeEventListener('click', handleDocumentClick)
})
</script>

<style scoped>
.masthead {
  display: flex;
  align-items: center;
  justify-content: space-between;
  height: var(--header-height);
  /* viewport-fit=cover lets content sit under a landscape notch — keep the
     brand and avatar clear of it. */
  padding: 0 max(1rem, env(safe-area-inset-right)) 0 max(1rem, env(safe-area-inset-left));
  background-color: var(--bg-surface);
  border-bottom: 1px solid var(--border-color);
  position: relative;
  z-index: 100;
  box-shadow: 0 1px 3px var(--shadow-sm);
  transition: padding 0.2s ease;
}

/* Desktop: three columns with equal sides, so the search sits at the true
   centre whatever the brand and the account controls measure. */
@media (min-width: 769px) {
  .masthead {
    display: grid;
    grid-template-columns: 1fr minmax(0, 37.5rem) 1fr;
  }

  .masthead-left {
    justify-self: start;
  }

  .masthead-end {
    justify-self: stretch;
  }
}

.masthead.mobile-search-active {
  padding: 0 0.5rem;
}

.masthead-left {
  display: flex;
  align-items: center;
  gap: 1rem;
}

.masthead-btn {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 2.5rem;
  height: 2.5rem;
  border: none;
  border-radius: 50%;
  background: transparent;
  color: var(--text-primary);
  cursor: pointer;
  transition: background-color 0.15s;
}

.masthead-btn:hover {
  background-color: var(--bg-hover);
}

.logo-wrap {
  display: flex;
  align-items: center;
  gap: 0.25rem;
  cursor: pointer;
  user-select: none;
}

.logo-icon-box {
  position: relative;
  display: flex;
  align-items: center;
  justify-content: center;
}

.logo-svg {
  display: block;
}

/* A tight, condensed bold wordmark from fonts the system already has:
   Avenir Next Condensed on macOS/iOS, Roboto Condensed on Android, Arial
   Narrow on Windows with Office; plain bold Roboto/Helvetica elsewhere. */
.logo-text {
  font-family: 'Avenir Next Condensed', 'Roboto Condensed', 'Arial Narrow', Roboto, 'Helvetica Neue', Arial, sans-serif;
  font-size: 1.625rem;
  font-weight: 700;
  font-stretch: condensed;
  letter-spacing: -0.07rem;
  line-height: 1;
  /* The font's box sits high: drop it so the ink centres on the icon. */
  margin-top: 0.25rem;
  color: var(--text-primary);
}

/* The region marker, as YouTube does it: small, muted, raised to the
   wordmark's cap height and tucked against its last letter. */
.logo-country {
  align-self: flex-start;
  margin-top: 0.125rem;
  margin-left: 0.0625rem;
  font-size: 0.625rem;
  line-height: 1;
  color: var(--text-secondary);
}

/* Centered Pill Search Bar */
.masthead-middle {
  position: relative;
  display: flex;
  align-items: center;
  flex: 0 1 37.5rem;
  margin: 0 1rem;
  transition: all 0.2s ease;
}

/* The right column: the greeting takes the room left of the controls and
   centres in it; the controls stay at the end. Its automatic minimum width
   (the controls) keeps the grid from squeezing the column under them. */
.masthead-end {
  display: flex;
  align-items: center;
  justify-content: flex-end;
}

/* The greeting in the docs titles' serif italic. All or nothing: the box is
   one line tall and wraps, and a zero-width ::before holds the first line,
   so text that does not fit whole wraps to the second line and is clipped
   rather than cut short. Also hidden below 1400px. */
.header-greeting {
  flex: 1;
  /* No intrinsic width: the column's minimum stays the controls' width, so
     a long greeting never widens it (it hides instead). */
  width: 0;
  min-width: 0;
  height: 1.5rem;
  margin-right: 1rem;
  display: flex;
  flex-wrap: wrap;
  justify-content: center;
  overflow: hidden;
  font-family: ui-serif, 'Iowan Old Style', Georgia, 'Times New Roman', serif;
  font-size: 1.125rem;
  font-style: italic;
  font-weight: 400;
  letter-spacing: -0.01rem;
  line-height: 1.5rem;
  color: var(--text-secondary);
  user-select: none;
}

.header-greeting::before {
  content: '';
  width: 0;
  height: 1.5rem;
}

.header-greeting-text {
  flex: none;
  white-space: nowrap;
}

/* The Japanese line: the Latin serifs have no kana, and the browser would
   fall back to a gothic face, so name the Mincho faces; upright, since a
   slanted Mincho is a synthetic oblique. */
.header-greeting:lang(ja) {
  font-family: 'Hiragino Mincho ProN', 'Yu Mincho', YuMincho, 'Noto Serif CJK JP', 'Noto Serif JP', serif;
  font-style: normal;
  letter-spacing: 0;
}

/* The Chinese line, the same way: the Song (Ming) faces, Traditional, upright. */
.header-greeting:lang(zh) {
  font-family: 'Songti TC', 'Noto Serif CJK TC', 'Noto Serif TC', 'Source Han Serif TC', PMingLiU, MingLiU, serif;
  font-style: normal;
  letter-spacing: 0;
}

@media (max-width: 1399px) {
  .header-greeting {
    display: none;
  }
}

.masthead-middle.mobile-search-open {
  flex: 1;
  margin: 0 0.5rem;
}

.search-form {
  display: flex;
  flex: 1;
  min-width: 0;
  width: 100%;
}

.search-input-wrap {
  display: flex;
  align-items: center;
  flex: 1;
  position: relative;
  border: 1px solid var(--border-input);
  border-radius: 2.5rem 0 0 2.5rem;
  background-color: var(--bg-input);
  padding: 0 0.25rem 0 1rem;
  height: var(--control-height);
  box-shadow: inset 0 1px 2px rgba(0, 0, 0, 0.05);
  transition: border-color 0.15s, box-shadow 0.15s;
}

.search-input-wrap:focus-within {
  border-color: var(--link-color);
  box-shadow: inset 0 1px 2px rgba(0, 0, 0, 0.05), 0 0 0 1px var(--link-color);
}

.search-input {
  flex: 1;
  border: none;
  background: transparent;
  outline: none;
  color: var(--text-primary);
  font-size: 0.9375rem;
  height: 100%;
  padding: 0;
  width: 100%;
}

.search-input::placeholder {
  color: var(--text-muted);
}

.clear-btn {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 1.75rem;
  height: 1.75rem;
  border: none;
  background: transparent;
  border-radius: 50%;
  color: var(--text-secondary);
  cursor: pointer;
}

.clear-btn:hover {
  background-color: var(--bg-hover);
  color: var(--text-primary);
}

.search-btn {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 4rem;
  height: var(--control-height);
  border: 1px solid var(--border-input);
  border-left: none;
  border-radius: 0 2.5rem 2.5rem 0;
  background-color: var(--bg-elevated);
  color: var(--text-primary);
  cursor: pointer;
  transition: background-color 0.15s;
}

.search-btn:hover {
  background-color: var(--bg-hover);
}

/* Right side controls */
.masthead-right {
  display: flex;
  align-items: center;
  gap: 0.5rem;
}

.auth-loading {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 2.5rem;
  height: 2.5rem;
}

.loading-spinner {
  width: 1.25rem;
  height: 1.25rem;
  border: 2px solid var(--border-color);
  border-top: 2px solid var(--accent-deep);
  border-radius: 50%;
  animation: spin 1s linear infinite;
}

@keyframes spin {
  to { transform: rotate(360deg); }
}

.auth-wrap {
  position: relative;
  display: flex;
  align-items: center;
  gap: 0.75rem;
}

/* YouTube Style Sign In Pill */
.signin-trigger-btn {
  display: flex;
  align-items: center;
  gap: 0.5rem;
  height: var(--control-height);
  padding: 0 0.75rem;
  border: 1px solid var(--accent-deep);
  border-radius: 2.5rem;
  background: transparent;
  color: var(--accent-deep);
  font-weight: 500;
  font-size: 0.875rem;
  cursor: pointer;
  transition: background-color 0.2s, box-shadow 0.2s;
}

.signin-trigger-btn:hover {
  background-color: var(--focus-ring);
  box-shadow: 0 1px 2px var(--shadow-sm);
}

.signin-icon-wrap {
  display: flex;
  align-items: center;
  color: var(--accent-deep);
}

/* User Controls and Dropdown Menu */
.user-control {
  position: relative;
}

.avatar-btn {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 2.25rem;
  height: 2.25rem;
  border: none;
  padding: 0;
  border-radius: 50%;
  cursor: pointer;
  background: transparent;
}

.user-avatar-circle {
  width: 2rem;
  height: 2rem;
  border-radius: 50%;
  background-color: var(--accent-deep);
  color: #ffffff;
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 0.875rem;
  font-weight: 700;
}

/* Floating Dropdown Menus */
.dropdown-menu {
  position: absolute;
  top: 100%;
  right: 0;
  margin-top: 0.5rem;
  width: 15rem;
  background-color: var(--bg-modal);
  border: 1px solid var(--border-color);
  border-radius: 0.75rem;
  box-shadow: 0 4px 20px var(--shadow-lg);
  padding: 0.5rem 0;
  z-index: 1000;
}

.user-profile-header {
  display: flex;
  align-items: center;
  gap: 0.75rem;
  padding: 0.75rem 1rem;
}

.user-identity {
  flex: 1;
  min-width: 0;
}

.user-name {
  font-size: 0.9375rem;
  font-weight: 600;
  color: var(--text-primary);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.user-id {
  font-size: 0.75rem;
  color: var(--text-secondary);
  margin-top: 0.125rem;
}

.dropdown-divider {
  height: 1px;
  background-color: var(--border-color);
  margin: 0.375rem 0;
}

.dropdown-item {
  display: flex;
  align-items: center;
  gap: 0.75rem;
  width: 100%;
  padding: 0.625rem 1rem;
  border: none;
  background: transparent;
  color: var(--text-primary);
  font-size: 0.875rem;
  text-align: left;
  cursor: pointer;
  transition: background-color 0.15s;
}

.dropdown-item:hover {
  background-color: var(--bg-hover);
}

.dropdown-item--danger {
  color: var(--danger);
}

.dropdown-item--danger:hover {
  background-color: var(--danger-bg);
}

/* Mobile responsive search overlay style */
@media (max-width: 768px) {
  .masthead-middle {
    display: none;
  }
  
  .masthead-middle.mobile-search-open {
    display: flex;
    position: absolute;
    top: 0;
    left: 3.5rem;
    right: 0.5rem;
    height: 100%;
    align-items: center;
    z-index: 101;
  }
}
/* Bell notification control styling */
.bell-control {
  position: relative;
  display: flex;
  align-items: center;
}

.bell-btn {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 2.25rem;
  height: 2.25rem;
  border: none;
  padding: 0;
  border-radius: 50%;
  cursor: pointer;
  background: transparent;
  color: var(--text-primary);
  position: relative;
  transition: background-color 0.2s;
}

.bell-btn:hover {
  background-color: var(--bg-hover);
}

.bell-icon {
  flex-shrink: 0;
}

.bell-badge {
  position: absolute;
  top: 6px;
  right: 6px;
  background-color: var(--accent);
  width: 8px;
  height: 8px;
  border-radius: 50%;
  border: 1.5px solid var(--bg-surface);
}

.bell-dropdown {
  position: absolute;
  top: 100%;
  right: 0;
  margin-top: 0.5rem;
  width: 20rem;
  max-height: 25rem;
  overflow-y: auto;
  border-radius: 0.75rem;
  border: 1px solid var(--border-color);
  background-color: var(--bg-elevated);
  box-shadow: 0 8px 24px var(--shadow-lg);
  z-index: 101;
  padding: 0.5rem 0;
  display: flex;
  flex-direction: column;
}

.bell-dropdown-header {
  padding: 0.5rem 1rem 0.25rem;
}

.bell-dropdown-header h3 {
  margin: 0;
  font-size: 0.9375rem;
  font-weight: 600;
  color: var(--text-primary);
}

.bell-empty-state {
  padding: 2.5rem 1rem;
  text-align: center;
  color: var(--text-secondary);
  font-size: 0.8125rem;
}

.bell-items {
  display: flex;
  flex-direction: column;
}

.bell-item {
  display: flex;
  align-items: center;
  gap: 0.75rem;
  padding: 0.625rem 1rem !important;
  text-align: left;
  width: 100%;
  border: none;
  background: transparent;
  cursor: pointer;
  transition: background-color 0.15s ease;
}

.bell-item:hover {
  background-color: var(--bg-hover);
}

.bell-avatar {
  width: 1.75rem;
  height: 1.75rem;
  border-radius: 50%;
  color: #ffffff;
  font-size: 0.75rem;
  font-weight: 700;
  display: flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
  text-transform: uppercase;
}

.bell-item-info {
  display: flex;
  flex-direction: column;
  min-width: 0;
  flex: 1;
}

.bell-item-title {
  font-size: 0.8125rem;
  font-weight: 600;
  color: var(--text-primary);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.bell-item-sub {
  font-size: 0.75rem;
  color: var(--text-secondary);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  margin-top: 0.125rem;
}
</style>
