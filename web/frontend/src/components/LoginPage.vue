<template>
  <div class="login-page">
    <!-- Escape hatch back to the app (the header "Sign In" routes here). -->
    <button class="login-close" type="button" @click="leaveLogin" :aria-label="$t('webAuth.close')">
      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
        <line x1="18" y1="6" x2="6" y2="18" />
        <line x1="6" y1="6" x2="18" y2="18" />
      </svg>
    </button>

    <div class="login-shell">
      <!-- Floating tutorial above the card; out of flow so the card never moves. -->
      <Transition name="login-fade">
        <TokenBookmarkletDemo
          v-if="step === 'token-get' && !demoDismissed"
          class="token-demo-float"
          @close="demoDismissed = true"
        />
      </Transition>

      <div
        ref="cardRef"
        class="login-card"
        :class="{ 'login-card--waiting': !modeDecided }"
        :aria-busy="showProgress"
      >
        <!-- A sign-in can take several seconds (the Worker waits on Yanhekt and
             Yanhe 2.0 from Hong Kong), so the card says it is working. -->
        <Transition name="login-progress">
          <div
            v-if="showProgress"
            class="login-progress"
            role="progressbar"
            :aria-label="$t('webAuth.signingIn')"
          />
        </Transition>
        <Transition name="login-fade" mode="out-in" @enter="focusStep">
          <div v-if="modeDecided" :key="step" class="login-grid" :class="{ 'login-grid--guided': isGuidedStep }">
            <!-- Left column: brand and heading -->
            <div class="login-head">
              <div class="login-logo">
                <span v-if="logoKind === 'bit'" class="login-logo-bit">
                  <img :src="bitLogoTextUrl" alt="" />
                </span>
                <span v-else class="login-logo-yanhekt" aria-hidden="true" />
              </div>
              <h1 class="login-title" tabindex="-1">
                {{ step === 'sms' ? $t('webAuth.smsTitle') : step === 'yanhe2-missed' ? $t('webAuth.yanhe2MissedTitle') : yanhe2Only ? $t('webAuth.yanhe2OnlyTitle') : showAccountPill ? $t('webAuth.welcomeTitle') : $t('webAuth.formTitle') }}
              </h1>
              <!-- Sign In to Yanhe 2.0: the account signed in now, which Yanhe 2.0 must match. -->
              <div v-if="yanhe2Only" class="login-account login-account--locked">
                <svg class="login-account-avatar" width="20" height="20" viewBox="0 0 24 24" aria-hidden="true">
                  <circle cx="12" cy="12" r="10" fill="none" stroke="currentColor" stroke-width="1.75" />
                  <circle cx="12" cy="9.5" r="3.25" fill="currentColor" />
                  <path d="M5.6 18.4a7.5 7.5 0 0 1 12.8 0" fill="currentColor" />
                </svg>
                <span class="login-account-name">{{ account }}</span>
              </div>
              <!-- Once the ID is entered, it shows as a pill; clicking it changes the account. -->
              <button
                v-else-if="showAccountPill"
                type="button"
                class="login-account"
                :disabled="isSubmitting"
                :aria-label="$t('webAuth.changeAccount', { account: username })"
                @click="changeAccount"
              >
                <svg class="login-account-avatar" width="20" height="20" viewBox="0 0 24 24" aria-hidden="true">
                  <circle cx="12" cy="12" r="10" fill="none" stroke="currentColor" stroke-width="1.75" />
                  <circle cx="12" cy="9.5" r="3.25" fill="currentColor" />
                  <path d="M5.6 18.4a7.5 7.5 0 0 1 12.8 0" fill="currentColor" />
                </svg>
                <span class="login-account-name">{{ username }}</span>
                <svg class="login-account-caret" width="16" height="16" viewBox="0 0 24 24" aria-hidden="true">
                  <path d="M7 10l5 5 5-5z" fill="currentColor" />
                </svg>
              </button>
              <p v-else class="login-subtitle">
                {{ step === 'sms' ? $t('webAuth.smsSubtitle') : step === 'yanhe2-missed' ? $t('webAuth.yanhe2MissedSubtitle') : $t('webAuth.continueSubtitle') }}
              </p>
            </div>

            <!-- Right column -->
            <div class="login-body">
              <!-- WebVPN edition, before Step 1: the campus sign-in WebVPN already has. -->
              <form v-if="step === 'webvpn'" class="login-form" @submit.prevent="submitWebvpn">
                <div class="login-fields">
                  <h2 class="login-method-title login-method-title--icon">
                    <svg class="login-row-icon" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                      <path d="M12 2.5 4.5 5.5v6c0 4.6 3.1 8.2 7.5 10 4.4-1.8 7.5-5.4 7.5-10v-6z" />
                      <path d="m8.75 12 2.25 2.25 4.25-4.5" />
                    </svg>
                    <span>{{ $t('webAuth.webvpnContinue') }}</span>
                  </h2>
                  <!-- The error takes the note's place, so the panel keeps its height. -->
                  <p v-if="shownError" class="login-error" role="alert">{{ shownError }}</p>
                  <p v-else class="login-note login-note--webvpn">{{ $t('webAuth.webvpnNote') }}</p>
                  <label class="login-remember">
                    <input v-model="keepWebvpn" type="checkbox" :disabled="isSubmitting" />
                    <span>{{ $t('webAuth.keepSignedIn') }}</span>
                  </label>
                </div>
                <div class="login-actions">
                  <button type="button" class="login-link-btn" :disabled="isSubmitting" @click="goStep(yanhe2Only ? 'choose' : 'username')">{{ $t('webAuth.tryAnotherWay') }}</button>
                  <button type="submit" class="login-next" :disabled="isSubmitting || isVerifyingToken || stepWait > 0" data-step-focus>
                    {{ $t('webAuth.tokenContinue') }}
                  </button>
                </div>
              </form>

              <!-- Step 1: enter the account before choosing a method. -->
              <form v-else-if="step === 'username'" class="login-form" @submit.prevent="submitUsername">
                <div class="login-fields">
                  <input
                    v-model="username"
                    name="username"
                    type="text"
                    class="login-input"
                    :placeholder="$t('webAuth.usernamePlaceholder')"
                    :aria-label="$t('webAuth.usernamePlaceholder')"
                    aria-describedby="login-combined-sign-in-note"
                    autocomplete="username"
                    autocapitalize="none"
                    spellcheck="false"
                    data-step-focus
                  />
                  <p id="login-combined-sign-in-note" class="login-note login-note--account">{{ $t('webAuth.combinedSignInNote') }}</p>
                </div>
                <div class="login-actions">
                  <button v-if="webvpnEdition" type="button" class="login-link-btn" @click="goStep('webvpn')">{{ $t('webAuth.back') }}</button>
                  <button type="submit" class="login-next" :disabled="!username.trim()">{{ $t('webAuth.next') }}</button>
                </div>
              </form>

              <!-- Step 2: choose a method. -->
              <div v-else-if="step === 'choose'" class="login-form">
                <div class="login-rows">
                  <h2 class="login-method-title" tabindex="-1" data-step-focus>{{ $t('webAuth.chooseMethod') }}</h2>
                  <button v-if="canContinueSaved" type="button" class="login-row" @click="goStep('saved')">
                    <svg class="login-row-icon" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                      <rect x="6.5" y="2.5" width="11" height="19" rx="2.5" />
                      <line x1="10.5" y1="18" x2="13.5" y2="18" />
                    </svg>
                    <span>{{ $t('webAuth.continueSavedSignIn') }}</span>
                  </button>
                  <button type="button" class="login-row" @click="goStep('password')">
                    <svg class="login-row-icon" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                      <rect x="4.5" y="10.5" width="15" height="10.5" rx="2.5" />
                      <path d="M8 10.5V7a4 4 0 0 1 8 0v3.5" />
                      <circle cx="12" cy="15.5" r="1.25" fill="currentColor" stroke="none" />
                    </svg>
                    <span>{{ $t('webAuth.signInWithPassword') }}</span>
                  </button>

                  <button type="button" class="login-row" @click="goStep('token-get')">
                    <svg class="login-row-icon" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                      <path d="m19 21-7-4-7 4V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v16z" />
                    </svg>
                    <span>{{ yanhe2Only ? $t('webAuth.yanhe2OnlyWithToken') : $t('webAuth.signInWithToken') }}</span>
                  </button>
                </div>
              </div>

              <!-- Signed in, but the Yanhe 2.0 half of the sign-in did not come along. -->
              <div v-else-if="step === 'yanhe2-missed'" class="login-form">
                <div class="login-fields">
                  <p class="login-note login-note--body" role="status" tabindex="-1" data-step-focus>
                    {{ yanhe2Missed === 'account_mismatch' ? $t('webAuth.yanhe2MissedMismatch') : $t('webAuth.yanhe2MissedNote') }}
                  </p>
                </div>
                <div class="login-actions">
                  <button type="button" class="login-link-btn" @click="retryYanhe2">{{ $t('webAuth.yanhe2MissedRetry') }}</button>
                  <button type="button" class="login-next" @click="leaveLogin">{{ $t('webAuth.yanhe2MissedContinue') }}</button>
                </div>
              </div>

              <!-- Step 3a′: Keep Me Signed In could not renew by itself because the
                   school wants a code; the page sends one only when asked here. -->
              <form v-else-if="step === 'saved'" class="login-form" @submit.prevent="continueSaved">
                <div class="login-fields login-fields--center">
                  <!-- The saved sign-in goes to the school, which may text a code to the phone. -->
                  <svg class="saved-art" viewBox="0 0 360 132" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
                    <!-- Saved sign-in card: avatar, name, masked password -->
                    <rect class="saved-card" x="34" y="30" width="116" height="72" rx="12" />
                    <circle class="saved-mark" cx="60" cy="56" r="10" />
                    <rect class="saved-mark" x="78" y="49" width="52" height="6" rx="3" />
                    <rect class="saved-mark saved-mark--soft" x="78" y="60" width="34" height="6" rx="3" />
                    <circle class="saved-dot" cx="54" cy="84" r="3.5" />
                    <circle class="saved-dot" cx="66" cy="84" r="3.5" />
                    <circle class="saved-dot" cx="78" cy="84" r="3.5" />
                    <circle class="saved-dot" cx="90" cy="84" r="3.5" />
                    <circle class="saved-dot" cx="102" cy="84" r="3.5" />
                    <!-- Saved badge -->
                    <circle class="saved-badge" cx="150" cy="30" r="12" />
                    <path class="saved-check" d="M144.5 30.5 l3.8 3.8 l7.2 -7.6" fill="none" />

                    <!-- On to the phone -->
                    <path class="saved-arrow" d="M170 66 H 214" fill="none" />
                    <path class="saved-arrow saved-arrow--head" d="M208 59 L 216 66 L 208 73" fill="none" />

                    <!-- Phone with the texted code -->
                    <rect class="saved-phone" x="236" y="10" width="72" height="112" rx="14" />
                    <rect class="saved-mark saved-mark--soft" x="262" y="18" width="20" height="4" rx="2" />
                    <rect class="saved-bubble" x="246" y="48" width="52" height="30" rx="10" />
                    <path class="saved-bubble" d="M254 76 l-4 9 l11 -7 z" />
                    <circle class="saved-code" cx="260" cy="63" r="3" />
                    <circle class="saved-code" cx="272" cy="63" r="3" />
                    <circle class="saved-code" cx="284" cy="63" r="3" />
                    <rect class="saved-mark saved-mark--soft" x="256" y="102" width="32" height="6" rx="3" />
                  </svg>
                  <div class="login-note-group">
                    <p class="login-note login-note--center">{{ $t('webAuth.savedSignInNote') }}</p>
                    <p class="login-note login-note--faint">{{ $t('webAuth.savedSignInSmsNote') }}</p>
                  </div>
                  <p v-if="shownError" class="login-error" role="alert">{{ shownError }}</p>
                </div>
                <div class="login-actions">
                  <button type="button" class="login-link-btn" :disabled="isSubmitting" @click="backToChoose">{{ $t('webAuth.tryAnotherWay') }}</button>
                  <button type="submit" class="login-next" :disabled="isSubmitting || stepWait > 0" data-step-focus>
                    {{ isSubmitting ? $t('webAuth.signingIn') : $t('webAuth.savedSignInContinue') }}
                  </button>
                </div>
              </form>

              <!-- Step 3a: campus password. -->
              <form v-else-if="step === 'password'" class="login-form" @submit.prevent="submitPassword">
                <div class="login-fields">
                  <!-- Pair the password with its account for browser password managers. -->
                  <input :value="account" name="username" type="text" autocomplete="username" hidden />
                  <input
                    v-model="password"
                    name="password"
                    type="password"
                    class="login-input"
                    :placeholder="$t('webAuth.passwordPlaceholder')"
                    :aria-label="$t('webAuth.passwordPlaceholder')"
                    autocomplete="current-password"
                    data-step-focus
                  />
                  <label class="login-remember">
                    <input v-model="keepSignedIn" type="checkbox" />
                    <span>{{ $t('webAuth.keepSignedIn') }}</span>
                  </label>
                  <p v-if="shownError" class="login-error" role="alert">{{ shownError }}</p>
                </div>
                <div class="login-actions">
                  <button type="button" class="login-link-btn" :disabled="isSubmitting" @click="backToChoose">{{ $t('webAuth.tryAnotherWay') }}</button>
                  <button
                    type="submit"
                    class="login-next"
                    :disabled="isSubmitting || !password || stepWait > 0"
                  >
                    {{ isSubmitting ? $t('webAuth.signingIn') : $t('webAuth.signIn') }}
                  </button>
                </div>
              </form>

              <!-- Campus SSO may require an SMS code before issuing a ticket. -->
              <form v-else-if="step === 'sms'" class="login-form" @submit.prevent="submitSms">
                <div class="login-fields">
                  <p class="login-note login-note--lead">
                    <template v-if="smsChallenge?.phoneHint">
                      {{ $t('webAuth.smsSentTo', { phone: smsChallenge.phoneHint }) }}
                    </template>
                    <template v-else>{{ $t('webAuth.smsSentToBoundPhone') }}</template>
                  </p>
                  <div class="sms-digits" @paste="onSmsPaste">
                    <input
                      v-for="(_, index) in SMS_CODE_LENGTH"
                      :key="index"
                      :ref="(el) => registerSmsDigit(el, index)"
                      :value="smsDigits[index]"
                      type="text"
                      inputmode="numeric"
                      autocomplete="one-time-code"
                      maxlength="1"
                      class="sms-digit"
                      :class="{ 'sms-digit--error': Boolean(errorMessage) }"
                      :disabled="isSubmitting"
                      :aria-label="$t('webAuth.smsDigitLabel', { index: index + 1 })"
                      :data-step-focus="index === 0 ? '' : undefined"
                      @input="onSmsInput(index, $event)"
                      @keydown="onSmsKeydown(index, $event)"
                    />
                  </div>
                  <p v-if="shownError" class="login-error" role="alert">{{ shownError }}</p>
                  <!-- Resend Code, like the school's own page: after a short wait,
                       and the school may answer that the last code still holds. -->
                  <p class="login-note sms-resend" aria-live="polite">
                    <template v-if="resendStatus">{{ resendStatus }}</template>
                    <template v-if="resendWait > 0">{{ $t('webAuth.smsResendIn', { seconds: resendWait }) }}</template>
                    <button
                      v-else
                      type="button"
                      class="sms-resend-btn"
                      :disabled="isSubmitting || isResending"
                      @click="resendSms"
                    >
                      {{ isResending ? $t('webAuth.smsResending') : $t('webAuth.smsResend') }}
                    </button>
                  </p>
                  <p class="login-note">{{ $t('webAuth.smsPrivacyNote') }}</p>
                </div>
                <div class="login-actions">
                  <button type="button" class="login-link-btn" @click="cancelSms">
                    {{ $t('webAuth.back') }}
                  </button>
                  <button
                    type="submit"
                    class="login-next"
                    :disabled="isSubmitting || smsCode.length < SMS_CODE_LENGTH || stepWait > 0"
                  >
                    {{ isSubmitting ? $t('webAuth.signingIn') : $t('webAuth.smsVerify') }}
                  </button>
                </div>
              </form>

              <!-- Step 3b: token — the draggable, SVG-drawn bookmarklet button -->
              <div v-else-if="step === 'token-get'" class="login-form">
                <div class="login-fields login-fields--center">
                  <div class="bm-stage">
                    <!-- Backdrop: bookmarks bar with a dashed drop-slot, and the arrow -->
                    <svg class="bm-art" viewBox="0 0 360 132" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
                      <rect class="bm-bar" x="18" y="2" width="324" height="22" rx="7" />
                      <rect class="bm-mark" x="32" y="9" width="30" height="8" rx="4" />
                      <rect class="bm-mark" x="70" y="9" width="22" height="8" rx="4" />
                      <rect class="bm-mark" x="100" y="9" width="22" height="8" rx="4" />
                      <rect class="bm-slot" x="150" y="6" width="44" height="14" rx="4" />

                      <path class="bm-arrow" d="M176 62 C 168 46 168 40 172 30" fill="none" />
                      <path class="bm-arrow" d="M166 36 L 172 28 L 178 36" fill="none" />
                    </svg>

                    <!-- Only the button is the drag source -->
                    <a
                      class="bm-link"
                      :href="bookmarkletHref"
                      @click.prevent
                      draggable="true"
                      :title="$t('webAuth.bookmarkletLabel')"
                    >
                      <svg class="bm-btn-art" viewBox="0 0 264 54" xmlns="http://www.w3.org/2000/svg" role="img" :aria-label="$t('webAuth.bookmarkletLabel')">
                        <defs>
                          <filter id="bmShadow" x="-25%" y="-25%" width="150%" height="170%">
                            <feDropShadow dx="0" dy="4" stdDeviation="5" flood-color="#000000" flood-opacity="0.18" />
                          </filter>
                        </defs>
                        <g filter="url(#bmShadow)">
                          <rect class="bm-btn" x="0" y="0" width="264" height="54" rx="15" />
                        </g>
                        <path class="bm-glyph" d="M44 14 a2 2 0 0 1 2 -2 h13 a2 2 0 0 1 2 2 v23 l-8.5 -6.5 -8.5 6.5 z" />
                        <text class="bm-label" x="148" y="33" text-anchor="middle">{{ $t('webAuth.bookmarkletLabel') }}</text>
                      </svg>
                    </a>

                    <!-- Little grab cursor to signal dragging, drawn over the button -->
                    <svg class="bm-cursor-art" viewBox="0 0 360 132" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
                      <path class="bm-cursor" d="M296 100 l 0 26 l 6.5 -6.5 l 4.5 10 l 5 -2 l -4.5 -10 l 9 -0.5 z" />
                    </svg>
                  </div>
                  <div class="login-note-group">
                    <!-- Sign in on aita, then on www, then click the bookmark on www (it reads both there). -->
                    <i18n-t :keypath="yanhe2Only ? 'webAuth.yanhe2OnlyTokenHint' : 'webAuth.tokenHint'" tag="p" class="login-note login-note--center">
                      <template #yanhekt>
                        <a class="login-inline-link" href="https://www.yanhekt.cn/" target="_blank" rel="noopener noreferrer">{{ $t('webAuth.tokenHintYanhekt') }}</a>
                      </template>
                      <!-- tokenHint names Yanhekt twice; one slot per placeholder, never one vnode reused -->
                      <template #yanhektPage>
                        <a class="login-inline-link" href="https://www.yanhekt.cn/" target="_blank" rel="noopener noreferrer">{{ $t('webAuth.tokenHintYanhekt') }}</a>
                      </template>
                      <template #yanhe2>
                        <a class="login-inline-link" href="https://aita.yanhekt.cn/" target="_blank" rel="noopener noreferrer">{{ $t('webAuth.tokenHintYanhe2') }}</a>
                      </template>
                    </i18n-t>
                    <p class="login-note login-note--faint">
                      {{ $t('webAuth.bookmarksBarHint', { key: bookmarksBarShortcut }) }}
                    </p>
                  </div>
                </div>
                <div class="login-actions">
                  <button type="button" class="login-link-btn" @click="backToChoose">{{ $t('webAuth.back') }}</button>
                  <button type="button" class="login-next" @click="goStep('token-paste')">
                    {{ $t('webAuth.tokenContinue') }}
                  </button>
                </div>
              </div>

              <!-- Finish token sign-in by pasting or verifying the returned sign-ins.
                   Yanhekt is required; Yanhe 2.0 is optional. -->
              <form v-else class="login-form" @submit.prevent="submitToken">
                <div class="login-fields">
                  <div v-if="!yanhe2Only" class="login-field">
                    <input
                      v-model="tokenInput"
                      type="text"
                      class="login-input"
                      :placeholder="$t('webAuth.tokenPlaceholder')"
                      :aria-label="$t('webAuth.tokenPlaceholder')"
                      autocomplete="off"
                      spellcheck="false"
                      data-step-focus
                    />
                    <p v-if="legacyReturn" class="login-note">{{ $t('webAuth.returnOutdated') }}</p>
                  </div>
                  <div class="login-field">
                    <input
                      v-model="yanhe2Input"
                      type="text"
                      class="login-input"
                      :placeholder="yanhe2Placeholder"
                      :aria-label="yanhe2Placeholder"
                      autocomplete="off"
                      spellcheck="false"
                      :data-step-focus="yanhe2Only ? '' : undefined"
                      @input="yanhe2Error = ''"
                    />
                    <p v-if="yanhe2Error" class="login-error" role="alert">{{ yanhe2Error }}</p>
                    <p v-else-if="yanhe2ReturnNote" class="login-note">{{ yanhe2ReturnNote }}</p>
                    <p v-else-if="yanhe2Only && legacyReturn" class="login-note">{{ $t('webAuth.returnOutdated') }}</p>
                  </div>
                  <p v-if="shownError" class="login-error" role="alert">{{ shownError }}</p>
                </div>
                <div class="login-actions">
                  <button type="button" class="login-link-btn" @click="goStep('token-get')">{{ $t('webAuth.back') }}</button>
                  <button
                    type="submit"
                    class="login-next"
                    :disabled="isSubmitting || !(yanhe2Only ? yanhe2Input : tokenInput).trim()"
                  >
                    {{ isSubmitting ? $t('webAuth.signingIn') : $t('webAuth.tokenConfirm') }}
                  </button>
                </div>
              </form>
            </div>
          </div>
        </Transition>

        <div v-if="isVerifyingToken" class="login-verifying">
          <div class="login-spinner"></div>
        </div>
      </div>

      <!-- Footer outside the card, page-level (mirrors Google's) -->
      <footer class="login-footer">
        <div ref="langRef" class="login-lang-wrap">
          <button
            type="button"
            class="login-lang"
            :aria-expanded="langOpen"
            @click="langOpen = !langOpen"
          >
            <span>{{ languageLabel }}</span>
            <svg class="login-lang-caret" :class="{ open: langOpen }" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
              <polyline points="6 9 12 15 18 9" />
            </svg>
          </button>
          <div v-if="langOpen" class="login-lang-menu">
            <button
              v-for="opt in languageOptions"
              :key="opt.value"
              type="button"
              class="login-lang-item"
              :class="{ active: opt.value === currentLang }"
              @click="chooseLanguage(opt.value)"
            >
              {{ opt.label }}
            </button>
          </div>
        </div>
        <nav class="login-legal">
          <RouterLink class="login-legal-link" :to="{ name: 'privacy' }">{{ $t('legal.privacy') }}</RouterLink>
          <RouterLink class="login-legal-link" :to="{ name: 'terms' }">{{ $t('legal.terms') }}</RouterLink>
          <RouterLink class="login-legal-link" :to="{ name: 'copyright' }">{{ $t('legal.copyright') }}</RouterLink>
        </nav>
      </footer>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, nextTick, onMounted, onUnmounted, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { useRoute, useRouter } from 'vue-router'
import { authStore } from '../stores/authStore'
import { generateBookmarklet } from '../lib/bookmarklet'
import { extractYanhe2Jwt, type Yanhe2ReturnState } from '../lib/bookmarkletReturn'
import type { SignInAttempt, Yanhe2AdoptError } from '../stores/authStore'
import TokenBookmarkletDemo from './TokenBookmarkletDemo.vue'
import { setLanguageMode } from '../stores/settingsStore'
import { getCurrentLocale } from '../i18n'
import bitLogoTextUrl from '../assets/bit-logo-text.svg?url'

const { t, locale } = useI18n()
const router = useRouter()
const route = useRoute()
const { isLoggedIn, isVerifyingToken } = authStore

/** Reject open redirects: only same-origin relative paths. */
function isSafeRedirect(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    value.startsWith('/') &&
    !value.startsWith('//') &&
    !value.startsWith('/\\') &&
    !value.includes('://')
  )
}

type Step = 'webvpn' | 'username' | 'choose' | 'saved' | 'password' | 'sms' | 'token-get' | 'token-paste' | 'yanhe2-missed'
const webvpnEdition = __WEBVPN__
const step = ref<Step>(webvpnEdition ? 'webvpn' : 'username')
// The saved sign-in panel is laid out like the bookmark panel (art centred in
// the column), not pushed down to the title line like the entry fields.
const isGuidedStep = computed(() => step.value === 'webvpn' || step.value === 'username' || step.value === 'choose' || step.value === 'password')
const logoKind = computed(() => (step.value === 'saved' || step.value === 'password' || step.value === 'sms' ? 'bit' : 'yanhekt'))
const username = ref('')
const password = ref('')
// Off by default: storing the sealed sign-in is an explicit choice.
const keepSignedIn = ref(false)
const tokenInput = ref('')
const yanhe2Input = ref('')
const yanhe2Error = ref('')
const errorMessage = ref('')
const isSubmitting = ref(false)
/** Why the last full sign-in came without Yanhe 2.0, for the `yanhe2-missed` step. */
const yanhe2Missed = ref<SignInAttempt['yanhe2Missed']>()
/** Submitting, or still checking (and maybe renewing) the stored session. */
const showProgress = computed(() => isSubmitting.value || !modeDecided.value)

/** Campus SSO accepts 4–8 digits but only ever issues six. */
const SMS_CODE_LENGTH = 6
const smsCode = ref('')
const smsInputs = ref<HTMLInputElement[]>([])
const { smsChallenge, signInPausedUntil } = authStore

// ---- Clock: the code step's Resend wait and the sign-in pace countdown ----
const now = ref(Date.now())
let clock: ReturnType<typeof setInterval> | null = null
const secondsUntil = (at: number) => Math.max(0, Math.ceil((at - now.value) / 1000))
/** Seconds until a sign-in (`/api/login`, the code check) may be sent again. */
const loginWait = computed(() => secondsUntil(signInPausedUntil.value.login))
/** Seconds until a code may be texted again. */
const sendWait = computed(() => secondsUntil(signInPausedUntil.value.send))
const pauseWait = computed(() => Math.max(loginWait.value, sendWait.value))
/**
 * The wait that holds this step's main button. The code step's Resend line
 * counts its own wait down, so only checking the code counts there.
 */
const stepWait = computed(() => (step.value === 'sms' ? loginWait.value : pauseWait.value))
/**
 * The error line: the last failure, or while sign-ins are paced (HTTP 429)
 * and nothing else is to say, a countdown that clears itself.
 */
const shownError = computed(() => {
  if (errorMessage.value) return errorMessage.value
  return stepWait.value > 0 ? t('webAuth.tooManyAttempts', { seconds: stepWait.value }) : ''
})
/** Tick while the code step shows or a pace is running; stop otherwise. */
const updateClock = () => {
  now.value = Date.now()
  const paceEnds = Math.max(signInPausedUntil.value.login, signInPausedUntil.value.send)
  const needed = step.value === 'sms' || paceEnds > now.value
  if (needed && !clock) clock = setInterval(updateClock, 1000)
  else if (!needed && clock) {
    clearInterval(clock)
    clock = null
  }
}
watch([step, signInPausedUntil], updateClock, { immediate: true })
onUnmounted(() => {
  if (clock) clearInterval(clock)
})

const smsDigits = computed(() => {
  const characters = smsCode.value.split('')
  return Array.from({ length: SMS_CODE_LENGTH }, (_, index) => characters[index] ?? '')
})
// Session-scoped: closing the tutorial keeps it closed until the next page load.
const demoDismissed = ref(false)

// Sign-in link return (bookmarklet or desktop): pre-fill the paste step so the
// user reviews + verifies. Don't auto-bounce home for an existing session while
// this form is up.
const filledFromBookmarklet = ref(false)
/**
 * Sign In to Yanhe 2.0: someone is signed in, so the page adds Yanhe 2.0 to
 * that account instead of signing in. Decided here, once the stored session
 * has been checked, and not from the URL: the bookmark comes back without
 * saying which it was for.
 */
const yanhe2Only = ref(false)
/**
 * Hold the form back until the stored session has been checked, so the ID
 * step never shows (and is never autofilled) before Sign In to Yanhe 2.0.
 */
const modeDecided = ref(authStore.token.value === null)
/**
 * The account being signed in. In Sign In to Yanhe 2.0 it is always the one
 * signed in now, never the ID field, which browser autofill can still write.
 */
const account = computed(() => (yanhe2Only.value ? authStore.userId.value : username.value))
// A bare ?token= link: an old bookmark or an old desktop build.
const legacyReturn = ref(false)
// What the bookmarklet found on aita; null when the link said nothing.
const yanhe2ReturnState = ref<Yanhe2ReturnState | null>(null)
const pending = authStore.takePendingSignIn()
if (pending) {
  tokenInput.value = pending.token
  yanhe2Input.value = pending.yanhe2
  legacyReturn.value = pending.legacy
  yanhe2ReturnState.value = pending.yanhe2State
  step.value = 'token-paste'
  filledFromBookmarklet.value = true
}

// How to add Yanhe 2.0 when the bookmarklet came back without it; gone once
// something is pasted in the field.
const yanhe2ReturnNote = computed(() => {
  if (yanhe2Input.value.trim()) return ''
  const only = yanhe2Only.value
  if (yanhe2ReturnState.value === 'missing') return t(only ? 'webAuth.yanhe2OnlyMissing' : 'webAuth.yanhe2Missing')
  if (yanhe2ReturnState.value === 'expired') return t(only ? 'webAuth.yanhe2OnlyExpired' : 'webAuth.yanhe2Expired')
  return ''
})

const yanhe2Placeholder = computed(() =>
  t(yanhe2Only.value ? 'webAuth.yanhe2OnlyPlaceholder' : 'webAuth.yanhe2Placeholder'),
)

const bookmarkletHref = computed(() =>
  generateBookmarklet(locale.value.startsWith('zh') ? 'zh' : 'en'),
)

// The bookmarks bar can't be detected from a page, so the hint always shows —
// only the shortcut adapts. It is ⌘⇧B / Ctrl+Shift+B across every major browser.
const bookmarksBarShortcut = (() => {
  const platform =
    (navigator as { userAgentData?: { platform?: string } }).userAgentData?.platform ??
    navigator.platform ??
    ''
  return /mac|iphone|ipad|ipod/i.test(platform) ? '⌘⇧B' : 'Ctrl+Shift+B'
})()

const currentLang = computed(() => getCurrentLocale())
const languageOptions = [
  { value: 'en' as const, label: 'English (United States)' },
  { value: 'zh' as const, label: '中文（简体）' },
]
const languageLabel = computed(
  () => languageOptions.find((o) => o.value === currentLang.value)?.label ?? 'English (United States)',
)

const langOpen = ref(false)
const langRef = ref<HTMLElement | null>(null)

const chooseLanguage = (value: 'en' | 'zh') => {
  setLanguageMode(value)
  langOpen.value = false
}

const onDocClick = (e: MouseEvent) => {
  if (langOpen.value && langRef.value && !langRef.value.contains(e.target as Node)) {
    langOpen.value = false
  }
}
onMounted(() => document.addEventListener('click', onDocClick))

// The step transition's enter hook does not run on first render.
const cardRef = ref<HTMLElement | null>(null)
onMounted(() => {
  if (cardRef.value) focusStep(cardRef.value)
})
onUnmounted(() => document.removeEventListener('click', onDocClick))

/** Leave login: honor a safe `redirect` query, else home. */
const leaveLogin = () => {
  const raw = route.query.redirect
  const target = Array.isArray(raw) ? raw[0] : raw
  void router.push(isSafeRedirect(target) ? target : { name: 'home' })
}

/** Leave, unless Yanhe 2.0 was tried and missed: then say so first. */
const finishSignedIn = (result: Pick<SignInAttempt, 'yanhe2Missed'>) => {
  if (!result.yanhe2Missed) {
    leaveLogin()
    return
  }
  password.value = ''
  yanhe2Missed.value = result.yanhe2Missed
  goStep('yanhe2-missed')
}

/** On to Sign In to Yanhe 2.0, the same flow this page offers a signed-in user without it. */
const retryYanhe2 = () => {
  yanhe2Only.value = true
  username.value = authStore.userId.value
  goStep(webvpnEdition ? 'webvpn' : 'choose')
}

const focusStep = (el: Element) => {
  // The out-in transition mounts the new form after the previous one leaves.
  const target = el.querySelector<HTMLElement>('[data-step-focus]') ?? el.querySelector('h1')
  target?.focus()
}

const goStep = (s: Step) => {
  errorMessage.value = ''
  step.value = s
}

// Its own box: nothing secret is stored, but it is still an explicit choice.
const keepWebvpn = ref(false)

const submitWebvpn = async () => {
  if (isSubmitting.value) return
  errorMessage.value = ''
  isSubmitting.value = true
  try {
    if (yanhe2Only.value) {
      const added = await authStore.addYanhe2ThroughWebvpn(keepWebvpn.value)
      if (added.success) leaveLogin()
      else {
        errorMessage.value = added.yanhe2Error === 'account_mismatch'
          ? t('webAuth.yanhe2OnlyMismatch', { account: account.value })
          : t('webAuth.webvpnFailed')
      }
      return
    }
    const result = await authStore.loginThroughWebvpn(keepWebvpn.value)
    if (result.success) finishSignedIn(result)
    else if (result.reason !== 'rate_limited') { // shownError counts that wait down
      errorMessage.value = t(result.reason === 'no_session' ? 'webAuth.webvpnEnded' : 'webAuth.webvpnFailed')
    }
  } finally {
    isSubmitting.value = false
  }
}

const submitUsername = () => {
  const account = username.value.trim()
  if (!account) return
  username.value = account
  goStep('choose')
}

const editUsername = () => {
  // A changed account confirms Keep Me Signed In again; Try Another Way keeps it.
  keepSignedIn.value = false
  goStep('username')
}

// Token sign-in never uses the ID, so the pill shows only on the campus steps.
const showAccountPill = computed(
  () => Boolean(username.value) && (step.value === 'choose' || step.value === 'saved' || step.value === 'password' || step.value === 'sms'),
)

const changeAccount = () => {
  if (isSubmitting.value) return
  if (step.value === 'sms') {
    authStore.cancelSmsChallenge()
    smsCode.value = ''
  }
  password.value = ''
  editUsername()
}

const backToChoose = () => {
  password.value = ''
  // Bookmarklet returns can reach the token screens without entering an ID.
  if (yanhe2Only.value || username.value) goStep('choose')
  else editUsername()
}

/** What a campus sign-in (typed password or saved sign-in) came back with. */
const handleCampusResult = (result: SignInAttempt) => {
  if (result.success) {
    finishSignedIn(result)
  } else if (result.yanhe2Error) {
    errorMessage.value = yanhe2CampusError(result.yanhe2Error)
  } else if (result.smsRequired) {
    password.value = ''
    smsCode.value = ''
    goStep('sms')
  } else if (result.reason === 'rate_limited') {
    errorMessage.value = '' // shownError counts the wait down
  } else {
    errorMessage.value = result.error || t('webAuth.invalidToken')
  }
}

const submitPassword = async () => {
  if (isSubmitting.value || !account.value || !password.value) return
  isSubmitting.value = true
  errorMessage.value = ''
  try {
    handleCampusResult(await authStore.loginWithPassword(
      account.value,
      password.value,
      keepSignedIn.value,
      yanhe2Only.value ? 'yanhe2' : 'full',
    ))
  } finally {
    isSubmitting.value = false
  }
}

/**
 * The account Keep Me Signed In can sign in from here: the signed-in one
 * (Sign In to Yanhe 2.0), or the one whose dead session it could not renew
 * without a code. Read when the page decides its mode; empty when none.
 */
const savedAccount = ref('')
const canContinueSaved = computed(() => Boolean(savedAccount.value) && savedAccount.value === account.value)

/** Continue with Saved Sign-In: may text a code, like a typed password. */
const continueSaved = async () => {
  if (isSubmitting.value) return
  isSubmitting.value = true
  errorMessage.value = ''
  try {
    const result = await authStore.continueSavedSignIn()
    savedAccount.value = authStore.savedSignInAccount()
    handleCampusResult(result)
    // A copy the school no longer accepts is forgotten: on to the password,
    // keeping the reason.
    if (step.value === 'saved' && !canContinueSaved.value) {
      const reason = errorMessage.value
      goStep('password')
      errorMessage.value = reason
    }
  } finally {
    isSubmitting.value = false
  }
}

/** Back from the code step: to the saved sign-in when there is one, else the password. */
const leaveSmsStep = () => goStep(canContinueSaved.value ? 'saved' : 'password')

// ---- SMS second factor ----------------------------------------------------

const registerSmsDigit = (el: unknown, index: number) => {
  if (el instanceof HTMLInputElement) smsInputs.value[index] = el
}

const focusSmsDigit = (index: number) => {
  const clamped = Math.min(Math.max(index, 0), SMS_CODE_LENGTH - 1)
  void nextTick(() => smsInputs.value[clamped]?.focus())
}

const writeSmsCode = (next: string) => {
  smsCode.value = next.replace(/\D/g, '').slice(0, SMS_CODE_LENGTH)
}

const onSmsInput = (index: number, event: Event) => {
  const input = event.target as HTMLInputElement
  const typed = input.value.replace(/\D/g, '')
  // Rendering follows smsCode, so reset the DOM value and let the state drive
  // it back — otherwise a rejected character would linger in the box.
  input.value = smsDigits.value[index] ?? ''
  if (!typed) return

  const characters = [...smsDigits.value]
  // Autofill can drop a whole code into one box; spread it from here.
  for (let offset = 0; offset < typed.length && index + offset < SMS_CODE_LENGTH; offset++) {
    characters[index + offset] = typed[offset]
  }
  writeSmsCode(characters.join(''))
  focusSmsDigit(index + typed.length)
}

const onSmsKeydown = (index: number, event: KeyboardEvent) => {
  if (event.key === 'Backspace') {
    event.preventDefault()
    const characters = [...smsDigits.value]
    // Deleting an empty box steps back and clears the previous one.
    const target = characters[index] ? index : index - 1
    if (target < 0) return
    characters[target] = ''
    writeSmsCode(characters.join('').trimEnd())
    focusSmsDigit(target)
  } else if (event.key === 'ArrowLeft') {
    event.preventDefault()
    focusSmsDigit(index - 1)
  } else if (event.key === 'ArrowRight') {
    event.preventDefault()
    focusSmsDigit(index + 1)
  }
}

const onSmsPaste = (event: ClipboardEvent) => {
  const numeric = (event.clipboardData?.getData('text') ?? '').replace(/\D/g, '')
  if (!numeric) return
  event.preventDefault()
  writeSmsCode(numeric)
  focusSmsDigit(numeric.length)
}

const submitSms = async () => {
  if (isSubmitting.value) return
  isSubmitting.value = true
  errorMessage.value = ''
  try {
    const result = await authStore.submitSmsCode(smsCode.value)
    if (result.success) {
      smsCode.value = ''
      finishSignedIn(result)
      return
    }

    // A dead challenge cannot be retried — go back and start from the password.
    if (result.reason === 'challenge_expired' || !smsChallenge.value) {
      leaveSmsStep()
      errorMessage.value = t('webAuth.smsExpired')
      return
    }

    if (result.yanhe2Error) {
      cancelSms()
      errorMessage.value = yanhe2CampusError(result.yanhe2Error)
      return
    }

    // Paced: the code was never checked, so keep it for when the wait is
    // over (shownError counts it down).
    if (result.reason === 'rate_limited') return

    smsCode.value = ''
    errorMessage.value =
      result.reason === 'code_rejected' ? t('webAuth.smsRejected') : result.error || t('webAuth.smsFailed')
    focusSmsDigit(0)
  } finally {
    isSubmitting.value = false
  }
}

/** Seconds between texts, like the school's own Send button. */
const RESEND_WAIT_MS = 60_000
const isResending = ref(false)
/** What the last Resend Code did, shown beside the button. */
const resendStatus = ref('')
// Resend Code's wait counts from when the code was sent; the sign-in pace
// (paced sign-in requests, see authStore.signInPausedUntil) may hold it longer.
const resendWait = computed(() => {
  const sentAt = smsChallenge.value?.sentAt ?? 0
  return Math.max(0, Math.ceil((sentAt + RESEND_WAIT_MS - now.value) / 1000), sendWait.value)
})
watch(step, (current) => {
  if (current !== 'sms') resendStatus.value = ''
})

const resendSms = async () => {
  if (isResending.value || isSubmitting.value) return
  isResending.value = true
  errorMessage.value = ''
  resendStatus.value = ''
  try {
    const result = await authStore.resendSmsCode()
    now.value = Date.now()
    if (result.success) {
      resendStatus.value = t(result.stillValid ? 'webAuth.smsResendStillValid' : 'webAuth.smsResent')
      smsCode.value = ''
      focusSmsDigit(0)
    } else if (result.reason === 'challenge_expired' || !smsChallenge.value) {
      leaveSmsStep()
      errorMessage.value = t('webAuth.smsExpired')
    } else if (result.reason !== 'rate_limited') {
      // (Paced: the Resend line counts down instead.)
      errorMessage.value = result.error || t('webAuth.smsResendFailed')
    }
  } finally {
    isResending.value = false
  }
}

const cancelSms = () => {
  authStore.cancelSmsChallenge()
  smsCode.value = ''
  password.value = ''
  leaveSmsStep()
}

const YANHE2_ERROR_KEYS: Record<Yanhe2AdoptError, string> = {
  unreadable: 'webAuth.yanhe2PasteUnreadable',
  expired: 'webAuth.yanhe2PasteExpired',
  rejected: 'webAuth.yanhe2PasteRejected',
  account_mismatch: 'webAuth.yanhe2PasteMismatch',
  unavailable: 'webAuth.yanhe2PasteUnavailable',
}

/** The paste step in Sign In to Yanhe 2.0, where there is nothing to clear and continue without. */
const YANHE2_ONLY_ERROR_KEYS: Record<Yanhe2AdoptError, string> = {
  unreadable: 'webAuth.yanhe2OnlyUnreadable',
  expired: 'webAuth.yanhe2OnlyExpired',
  rejected: 'webAuth.yanhe2OnlyRejected',
  account_mismatch: 'webAuth.yanhe2OnlyMismatch',
  unavailable: 'webAuth.yanhe2OnlyUnavailable',
}

/** A campus sign-in made for Yanhe 2.0 that did not bring it. */
const yanhe2CampusError = (error: Yanhe2AdoptError) =>
  t(error === 'account_mismatch' ? 'webAuth.yanhe2OnlyMismatch' : 'webAuth.yanhe2OnlyCampusFailed', { account: account.value })

const submitYanhe2Only = async () => {
  const jwt = extractYanhe2Jwt(yanhe2Input.value.trim())
  const message = (error: Yanhe2AdoptError) => t(YANHE2_ONLY_ERROR_KEYS[error], { account: account.value })
  if (!jwt) {
    yanhe2Error.value = message('unreadable')
    return
  }
  yanhe2Error.value = ''
  isSubmitting.value = true
  errorMessage.value = ''
  try {
    const result = await authStore.signInYanhe2WithJwt(jwt)
    if (result.success) leaveLogin()
    else if (result.yanhe2Error) yanhe2Error.value = message(result.yanhe2Error)
    else errorMessage.value = result.error || t('webAuth.invalidToken')
  } finally {
    isSubmitting.value = false
  }
}

const submitToken = async () => {
  if (isSubmitting.value) return
  if (yanhe2Only.value) return submitYanhe2Only()
  // The optional Yanhe 2.0 field: checked with aita alongside the Yanhekt
  // token, and a failure blocks the sign-in (clear the field to skip it).
  const pasted = yanhe2Input.value.trim()
  const jwt = pasted ? extractYanhe2Jwt(pasted) : ''
  if (pasted && !jwt) {
    yanhe2Error.value = t(YANHE2_ERROR_KEYS.unreadable)
    return
  }
  yanhe2Error.value = ''
  isSubmitting.value = true
  errorMessage.value = ''
  try {
    const result = await authStore.adoptToken(tokenInput.value.trim(), jwt ? { jwt } : undefined)
    if (result.success) {
      leaveLogin()
    } else if (result.yanhe2Error) {
      yanhe2Error.value = t(YANHE2_ERROR_KEYS[result.yanhe2Error])
    } else {
      errorMessage.value = result.error || t('webAuth.invalidToken')
    }
  } finally {
    isSubmitting.value = false
  }
}

// Already here when a renewal stops at a code (it runs after the page has
// decided its mode): move to the saved sign-in panel, unless the user is busy
// with another way.
watch(authStore.renewalNeedsCode, (pending) => {
  if (!pending || !modeDecided.value || isSubmitting.value) return
  if (step.value !== 'webvpn' && step.value !== 'username' && step.value !== 'choose') return
  authStore.takeRenewalNeedsCode()
  savedAccount.value = authStore.savedSignInAccount()
  if (!savedAccount.value) return
  if (isLoggedIn.value) {
    yanhe2Only.value = true
    username.value = authStore.userId.value
  } else {
    username.value = savedAccount.value
  }
  goStep('saved')
})

// Arriving signed in: Sign In to Yanhe 2.0 when that account has no Yanhe
// 2.0 session or a sign-in link came back; otherwise there is nothing to do.
let mounted = true
onUnmounted(() => {
  mounted = false
})
void authStore.ensureStoredSession().then(() => {
  if (!mounted) return
  savedAccount.value = authStore.savedSignInAccount()
  // A code was texted for a sign-in started here before the user left the
  // page (the app brings them back): pick up at the code.
  const challenge = smsChallenge.value
  if (challenge && challenge.expiresAt > Date.now() && !filledFromBookmarklet.value) {
    modeDecided.value = true
    yanhe2Only.value = challenge.purpose.kind === 'yanhe2' && isLoggedIn.value
    username.value = challenge.account
    goStep('sms')
    return
  }
  // A renewal stopped at a code (nothing sent) brought the user here.
  const renewalStopped = authStore.takeRenewalNeedsCode()
  if (!isLoggedIn.value) {
    modeDecided.value = true
    // Keep Me Signed In could not renew a dead session without a code (this
    // load, or before a reload of this tab): the saved sign-in panel.
    if (savedAccount.value && !filledFromBookmarklet.value) {
      username.value = savedAccount.value
      goStep('saved')
    }
    return
  }
  if (renewalStopped && savedAccount.value && !filledFromBookmarklet.value) {
    modeDecided.value = true
    yanhe2Only.value = true
    username.value = authStore.userId.value
    goStep('saved')
    return
  }
  if (!filledFromBookmarklet.value && authStore.yanhe2Session.value) {
    leaveLogin()
    return
  }
  modeDecided.value = true
  yanhe2Only.value = true
  username.value = authStore.userId.value
  if (!filledFromBookmarklet.value) goStep(webvpnEdition ? 'webvpn' : 'choose')
  // A sign-in link stays on the paste step, which loses its first field.
  else void nextTick(() => cardRef.value && focusStep(cardRef.value))
})
</script>

<style scoped>
/* ===== Page ===== */
.login-page {
  position: relative;
  display: flex;
  align-items: center;
  justify-content: center;
  min-height: 100vh;
  min-height: 100dvh;
  padding: 2rem;
  background-color: var(--bg-page);
}

.login-close {
  position: absolute;
  top: 1.5rem;
  right: 1.5rem;
  /* The shell is positioned and comes later in the DOM, so on phones — where
     the card stretches under this corner — it would swallow the taps. */
  z-index: var(--z-overlay);
  display: flex;
  align-items: center;
  justify-content: center;
  width: 2.5rem;
  height: 2.5rem;
  border: none;
  border-radius: 50%;
  background: transparent;
  color: var(--text-secondary);
  cursor: pointer;
  transition: background-color 0.15s;
}

.login-close:hover {
  background-color: var(--bg-hover);
}

/* ===== Card + footer wrapper (footer sits below the card) ===== */
.login-shell {
  position: relative;
  width: 100%;
  max-width: 58rem;
}

/* The tutorial floats above the card (shell top == card top), out of flow.
   Descendant selector outranks the component's own `position: relative`. */
.login-shell .token-demo-float {
  position: absolute;
  bottom: 100%;
  left: 50%;
  transform: translateX(-50%);
  margin-bottom: 1rem;
  width: min(30rem, 90vw);
}

@media (max-height: 940px) {
  .login-shell .token-demo-float {
    width: 24rem;
  }
}

@media (max-width: 720px), (max-height: 800px) {
  .login-shell .token-demo-float {
    display: none;
  }
}

.login-card {
  position: relative;
  border-radius: 1.75rem;
  background-color: var(--bg-surface);
  box-shadow: 0 1px 2px var(--shadow-sm), 0 12px 40px var(--shadow-sm);
  overflow: hidden;
}

html[data-theme='dark'] .login-card {
  background-color: var(--bg-elevated);
  box-shadow: none;
}

/* Indeterminate bar along the card's top edge; the card's radius and
   overflow clip it to the curve. */
.login-progress {
  position: absolute;
  inset: 0 0 auto;
  height: 0.25rem;
  overflow: hidden;
  background-color: var(--focus-ring);
  pointer-events: none;
}

.login-progress::before {
  content: '';
  position: absolute;
  inset: 0 auto 0 0;
  width: 40%;
  background-color: var(--accent-deep);
  animation: login-progress-slide 1.4s cubic-bezier(0.4, 0, 0.2, 1) infinite;
}

@keyframes login-progress-slide {
  from { transform: translateX(-100%); }
  to { transform: translateX(250%); }
}

/* Delayed in, so a quick answer never flashes the bar. */
.login-progress-enter-active {
  transition: opacity 0.2s ease 0.2s;
}

.login-progress-leave-active {
  transition: opacity 0.2s ease;
}

.login-progress-enter-from,
.login-progress-leave-to {
  opacity: 0;
}

@media (prefers-reduced-motion: reduce) {
  .login-progress::before {
    animation: none;
    width: 100%;
    opacity: 0.6;
  }
}

/* Holds the card's size while the stored session is checked. */
.login-card--waiting {
  min-height: 20rem;
}

.login-fade-enter-active,
.login-fade-leave-active {
  transition: opacity 0.15s ease;
}

.login-fade-enter-from,
.login-fade-leave-to {
  opacity: 0;
}

@media (prefers-reduced-motion: reduce) {
  .login-fade-enter-active,
  .login-fade-leave-active {
    transition: none;
  }
}

/* ===== Two-column grid ===== */
.login-grid {
  --login-logo-height: 2.25rem;
  --login-logo-gap: 1.75rem;
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 4rem;
  min-height: 24rem;
  padding: 3.5rem 4rem;
}

.login-grid--guided {
  min-height: 23rem;
  padding-block: 2.75rem;
}

/* Left column */
.login-head {
  display: flex;
  flex-direction: column;
}

.login-logo {
  margin-bottom: var(--login-logo-gap);
}

.login-logo-yanhekt {
  display: block;
  width: calc(var(--login-logo-height) * 95 / 40);
  height: var(--login-logo-height);
  background-color: var(--text-primary);
  -webkit-mask: url('../assets/yanhekt-wordmark.svg') center / contain no-repeat;
  mask: url('../assets/yanhekt-wordmark.svg') center / contain no-repeat;
}

.login-logo-bit {
  display: block;
  height: var(--login-logo-height);
  overflow: hidden;
}

.login-logo-bit img {
  display: block;
  height: var(--login-logo-height);
  width: auto;
  filter: brightness(0.18);
}

:root[data-theme="dark"] .login-logo-bit img {
  filter: none;
}

.login-title {
  margin: 0;
  font-size: 2.5rem;
  font-weight: 400;
  line-height: 1.15;
  letter-spacing: -0.01em;
  color: var(--text-primary);
}

.login-subtitle {
  margin: 1rem 0 0;
  font-size: 1rem;
  line-height: 1.4;
  color: var(--text-primary);
}

/* Account pill (stands in for the subtitle once the ID is known) */
.login-account {
  display: inline-flex;
  align-self: flex-start;
  align-items: center;
  gap: 0.5rem;
  max-width: 100%;
  margin-top: 1rem;
  padding: 0.3125rem 0.625rem 0.3125rem 0.375rem;
  border: 1px solid var(--text-muted);
  border-radius: 6.25rem;
  background: transparent;
  color: var(--text-primary);
  font-size: 0.875rem;
  font-weight: 500;
  line-height: 1.4;
  cursor: pointer;
  transition: background-color 0.15s;
}

.login-account:hover:not(:disabled) {
  background-color: var(--bg-hover);
}

.login-account:disabled,
.login-account--locked {
  cursor: default;
}

.login-account--locked {
  padding-right: 0.75rem;
}

.login-account:focus-visible {
  outline: 2px solid var(--accent-deep);
  outline-offset: 2px;
}

.login-account-avatar,
.login-account-caret {
  flex-shrink: 0;
  color: var(--text-secondary);
}

.login-account-name {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

/* Right column */
.login-body {
  display: flex;
  flex-direction: column;
  min-width: 0;
}

.login-grid--guided .login-body {
  /* Start the entry fields and method heading on the Sign In title line. */
  padding-top: calc(var(--login-logo-height) + var(--login-logo-gap));
}

/* ---- Method rows ---- */
.login-rows {
  flex: 1;
}

.login-method-title {
  margin: 0 0 0.5rem;
  color: var(--text-primary);
  font-size: 1.25rem;
  font-weight: 500;
  line-height: 1.4;
}

.login-method-title--icon {
  display: flex;
  align-items: center;
  gap: 0.75rem;
}

.login-row {
  display: flex;
  align-items: center;
  gap: 1rem;
  width: 100%;
  min-height: 3.5rem;
  padding: 0.75rem 0.25rem;
  border: none;
  border-bottom: 1px solid var(--border-color);
  background: transparent;
  color: var(--text-primary);
  font-size: 1rem;
  cursor: pointer;
  text-align: left;
  transition: background-color 0.15s;
}

.login-row:hover {
  background-color: var(--bg-hover);
}

.login-row-icon {
  flex-shrink: 0;
  color: var(--accent-deep);
}

/* ---- Forms ---- */
.login-form {
  display: flex;
  flex: 1;
  flex-direction: column;
}

.login-fields {
  display: flex;
  flex: 1;
  flex-direction: column;
  justify-content: center;
  gap: 1.25rem;
}

.login-grid--guided .login-fields {
  justify-content: flex-start;
  gap: 0.625rem;
}

.login-fields--center {
  align-items: center;
  text-align: center;
  gap: 1.75rem;
}

.login-input {
  width: 100%;
  box-sizing: border-box;
  height: 3.5rem;
  padding: 0 1rem;
  border: 1px solid var(--border-input);
  border-radius: 0.5rem;
  background-color: var(--bg-surface);
  color: var(--text-primary);
  font-size: 1rem;
  transition: border-color 0.15s, box-shadow 0.15s;
}

html[data-theme='dark'] .login-input {
  background-color: transparent;
}

.login-input::placeholder {
  color: var(--text-muted);
}

.login-grid--guided .login-input:not(:focus) {
  border-color: var(--text-muted);
}

.login-grid--guided .login-input::placeholder {
  color: var(--text-secondary);
}

.login-input:focus {
  border-color: var(--accent-deep);
  box-shadow: 0 0 0 1px var(--accent-deep);
  outline: none;
}

/* An input with the notes that belong to it. */
.login-field {
  display: flex;
  flex-direction: column;
  gap: 0.375rem;
}

.login-note {
  margin: 0;
  font-size: 0.8125rem;
  line-height: 1.45;
  color: var(--text-muted);
}

.login-note--account {
  margin-top: 1.25rem;
  color: var(--text-secondary);
  font-size: 0.875rem;
  line-height: 1.5;
}

.login-note--webvpn {
  color: var(--text-secondary);
  font-size: 0.875rem;
  line-height: 1.5;
}

.login-remember {
  display: flex;
  align-self: flex-start;
  align-items: center;
  gap: 0.625rem;
  min-height: 2rem;
  font-size: 0.9375rem;
  line-height: 1.45;
  color: var(--text-primary);
  cursor: pointer;
  user-select: none;
}

.login-remember input[type='checkbox'] {
  flex-shrink: 0;
  width: 1.25rem;
  height: 1.25rem;
  margin: 0;
  /* Align the native box with the visible text, not the line box. */
  transform: translateY(1px);
  accent-color: var(--accent-deep);
  cursor: inherit;
}

/* A step whose message is its whole content reads as body text, not a hint. */
.login-note--body {
  font-size: 1rem;
  line-height: 1.5;
  color: var(--text-primary);
}

.login-note--lead {
  color: var(--text-secondary);
}

.login-note-group {
  display: flex;
  width: 100%;
  flex-direction: column;
  gap: 0.375rem;
}

/* Always-on nudge: a page can't tell whether the bookmarks bar is showing. */
.login-note--faint {
  width: 100%;
  text-align: left;
  font-size: 0.75rem;
  line-height: 1.4;
  color: var(--text-muted);
  opacity: 0.7;
}

.login-note--center {
  width: 100%;
  text-align: left;
  font-size: 0.9375rem;
  line-height: 1.5;
  color: var(--text-secondary);
}

.login-inline-link {
  color: var(--accent-deep);
  font-weight: 500;
  text-decoration: none;
}

.login-inline-link:hover {
  text-decoration: underline;
}

.login-error {
  margin: 0;
  font-size: 0.8125rem;
  color: var(--danger);
  font-weight: 500;
}

/* ---- SMS second factor: Resend Code line ---- */
.sms-resend {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  gap: 0.25rem 0.5rem;
}

.sms-resend-btn {
  padding: 0;
  border: none;
  background: none;
  color: var(--accent-deep);
  font: inherit;
  font-weight: 600;
  cursor: pointer;
}

.sms-resend-btn:hover:not(:disabled) {
  text-decoration: underline;
}

.sms-resend-btn:disabled {
  color: var(--text-muted);
  cursor: default;
}

/* ---- SMS second factor: one box per digit ---- */
.sms-digits {
  display: flex;
  gap: 0.5rem;
}

.sms-digit {
  width: 100%;
  min-width: 0;
  box-sizing: border-box;
  height: 3.5rem;
  padding: 0;
  border: 1px solid var(--border-input);
  border-radius: 0.5rem;
  background-color: var(--bg-surface);
  color: var(--text-primary);
  font-size: 1.375rem;
  font-weight: 600;
  text-align: center;
  transition: border-color 0.15s, box-shadow 0.15s;
}

html[data-theme='dark'] .sms-digit {
  background-color: transparent;
}

.sms-digit:focus {
  border-color: var(--accent-deep);
  box-shadow: 0 0 0 1px var(--accent-deep);
  outline: none;
}

.sms-digit:disabled {
  opacity: 0.5;
}

.sms-digit--error {
  border-color: var(--danger);
}

.login-actions {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: 1rem;
  margin-top: 0.95rem;
}

.login-grid--guided .login-actions {
  gap: 1.5rem;
  margin-top: 1.5rem;
}

.login-link-btn {
  min-height: 2.5rem;
  padding: 0.5rem;
  border: none;
  background: transparent;
  color: var(--accent-deep);
  font-size: 0.875rem;
  font-weight: 600;
  cursor: pointer;
  border-radius: 0.375rem;
  transition: background-color 0.15s;
}

.login-link-btn:hover:not(:disabled) {
  background-color: var(--badge-active-bg);
}

.login-link-btn:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}

.login-next {
  height: 2.5rem;
  padding: 0 1.75rem;
  border: none;
  border-radius: 6.25rem;
  background-color: var(--accent-deep);
  color: var(--text-on-accent-deep);
  font-size: 0.875rem;
  font-weight: 600;
  cursor: pointer;
  transition: background-color 0.15s, box-shadow 0.15s;
}

.login-next:hover:not(:disabled) {
  background-color: var(--accent-deep-hover);
  box-shadow: 0 1px 3px var(--shadow-md);
}

.login-next:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}

:is(.login-row, .login-link-btn, .login-next, .login-remember input):focus-visible {
  outline: 2px solid var(--accent-deep);
  outline-offset: 2px;
}

.login-row:focus-visible {
  outline-offset: -2px;
}

/* ---- SVG-drawn bookmarklet art; only .bm-link (the button) is draggable ---- */
/* Use Your Saved Sign-In: same palette and size as the bookmark art. */
.saved-art {
  display: block;
  width: 100%;
  max-width: 21rem;
  height: auto;
  overflow: visible;
}

.saved-card {
  fill: var(--bg-hover);
}

.saved-mark,
.saved-dot {
  fill: var(--border-strong);
}

.saved-mark--soft {
  opacity: 0.6;
}

.saved-badge,
.saved-bubble {
  fill: var(--accent-deep);
}

.saved-check {
  stroke: #ffffff;
  stroke-width: 2.5;
  stroke-linecap: round;
  stroke-linejoin: round;
}

.saved-code {
  fill: #ffffff;
}

.saved-arrow {
  stroke: var(--accent-deep);
  stroke-width: 2;
  stroke-linecap: round;
  stroke-linejoin: round;
  stroke-dasharray: 4 5;
}

.saved-arrow--head {
  stroke-dasharray: none;
}

.saved-phone {
  fill: none;
  stroke: var(--border-strong);
  stroke-width: 2.5;
}

.bm-stage {
  position: relative;
  width: 100%;
  max-width: 21rem;
}

.bm-art {
  display: block;
  width: 100%;
  height: auto;
  overflow: visible;
}

/* Button box, as a fraction of the 360x132 backdrop viewBox: x=48 y=66 w=264 h=54 */
.bm-link {
  position: absolute;
  left: 13.3333%;
  top: 50%;
  width: 73.3333%;
  height: 40.9091%;
  cursor: grab;
  text-decoration: none;
  transition: transform 0.14s ease;
}

.bm-link:hover {
  transform: translateY(-2px);
}

.bm-link:active {
  cursor: grabbing;
}

.bm-btn-art {
  display: block;
  width: 100%;
  height: 100%;
  overflow: visible;
}

.bm-cursor-art {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  overflow: visible;
  pointer-events: none;
}

.bm-bar {
  fill: var(--bg-hover);
}

.bm-mark {
  fill: var(--border-strong);
}

.bm-slot {
  fill: none;
  stroke: var(--accent-deep);
  stroke-width: 1.5;
  stroke-dasharray: 3 3;
}

.bm-arrow {
  stroke: var(--accent-deep);
  stroke-width: 2;
  stroke-linecap: round;
  stroke-linejoin: round;
  stroke-dasharray: 4 5;
}

.bm-btn {
  fill: var(--accent-deep);
}

.bm-link:hover .bm-btn {
  fill: var(--accent-deep-hover);
}

.bm-glyph {
  fill: #ffffff;
}

.bm-label {
  fill: #ffffff;
  font-family: inherit;
  font-size: 17px;
  font-weight: 700;
}

.bm-cursor {
  fill: var(--text-primary);
  stroke: var(--bg-surface);
  stroke-width: 1.75;
  stroke-linejoin: round;
}

html[data-theme='dark'] .bm-cursor {
  stroke: var(--bg-elevated);
}

/* ---- Verifying overlay ---- */
.login-verifying {
  position: absolute;
  inset: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  background-color: var(--bg-surface);
  opacity: 0.85;
}

html[data-theme='dark'] .login-verifying {
  background-color: var(--bg-elevated);
}

.login-spinner {
  width: 1.75rem;
  height: 1.75rem;
  border: 2px solid var(--border-color);
  border-top-color: var(--accent-deep);
  border-radius: 50%;
  animation: login-spin 0.7s linear infinite;
}

@keyframes login-spin {
  to {
    transform: rotate(360deg);
  }
}

/* ===== Footer ===== */
.login-footer {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 1.5rem 0.5rem 0;
}

.login-lang-wrap {
  position: relative;
}

.login-lang {
  display: inline-flex;
  align-items: center;
  gap: 0.5rem;
  padding: 0.5rem 0.625rem;
  border: none;
  border-radius: 0.375rem;
  background: transparent;
  color: var(--text-secondary);
  font-size: 0.875rem;
  cursor: pointer;
  transition: background-color 0.15s;
}

.login-lang:hover {
  background-color: var(--bg-hover);
}

.login-lang-caret {
  transition: transform 0.15s ease;
}

.login-lang-caret.open {
  transform: rotate(180deg);
}

.login-lang-menu {
  position: absolute;
  bottom: calc(100% + 0.375rem);
  left: 0;
  width: max-content;
  min-width: 100%;
  padding: 0.375rem 0;
  border: 1px solid var(--border-color);
  border-radius: 0.5rem;
  background-color: var(--bg-surface);
  box-shadow: 0 6px 24px var(--shadow-lg);
  z-index: var(--z-dropdown);
}

html[data-theme='dark'] .login-lang-menu {
  background-color: var(--bg-elevated);
}

.login-lang-item {
  display: block;
  width: 100%;
  padding: 0.5rem 1rem;
  border: none;
  background: transparent;
  color: var(--text-primary);
  font-size: 0.875rem;
  white-space: nowrap;
  text-align: left;
  cursor: pointer;
  transition: background-color 0.15s;
}

.login-lang-item:hover {
  background-color: var(--bg-hover);
}

.login-lang-item.active {
  background-color: var(--badge-active-bg);
  color: var(--accent-deep);
}

.login-legal {
  display: flex;
  align-items: center;
  gap: 1.75rem;
}

.login-legal-link {
  font-size: 0.875rem;
  color: var(--text-secondary);
  text-decoration: none;
  cursor: pointer;
}

.login-legal-link:hover {
  color: var(--text-primary);
  text-decoration: underline;
}

/* ===== Responsive ===== */
/* Phone layout drops the card entirely, the way Google's sign-in does: the
   sheet colour becomes the page, content runs to the gutters, and the footer
   is pinned to the bottom of the viewport instead of hugging the card. */
@media (max-width: 720px) {
  .login-page {
    align-items: stretch;
    padding: 1.5rem 1.5rem 1rem;
    background-color: var(--bg-surface);
  }

  html[data-theme='dark'] .login-page {
    background-color: var(--bg-elevated);
  }

  .login-shell {
    display: flex;
    flex-direction: column;
  }

  .login-card,
  html[data-theme='dark'] .login-card {
    flex: 1;
    border-radius: 0;
    background-color: transparent;
    box-shadow: none;
    overflow: visible;
  }

  .login-grid {
    grid-template-columns: 1fr;
    gap: 2rem;
    min-height: 0;
    padding: 2rem 0 0;
  }

  .login-grid--guided .login-body {
    padding-top: 0;
  }

  .login-title {
    font-size: 2rem;
  }

  .login-footer {
    flex-direction: column;
    gap: 1rem;
    align-items: flex-start;
    padding: 2rem 0 0;
  }

  /* Pull the button's own padding back so its label lines up with the links. */
  .login-lang {
    margin-left: -0.625rem;
  }

  .login-legal {
    flex-wrap: wrap;
    gap: 0.75rem 1.5rem;
  }
}
</style>
