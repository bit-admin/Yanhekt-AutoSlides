import { activeDialog } from '@shared/ui/dialog'
import { isPressable } from '@features/video/useVideoKeyboard'

const SEEK_SECONDS = 5
const LONG_SEEK_SECONDS = 10
const VOLUME_STEP = 0.05

export interface LecturePlayerKeyboardOptions {
  root: () => HTMLElement | null
  /** Closes an open popover; false when none was open. */
  closePanels: () => boolean
  togglePlay: () => void
  seekBy: (delta: number) => void
  adjustVolume: (delta: number) => void
  toggleMute: () => void
  back: () => void
}

/**
 * Keymap for the local player. It listens on the window because in fullscreen
 * everything outside the fullscreen element is inert: the player's root cannot
 * hold focus, and keys pressed with nothing focused go to the body. Bubble
 * phase, so a control inside the player that uses a key itself comes first.
 */
export function useLecturePlayerKeyboard(options: LecturePlayerKeyboardOptions) {
  const onKeydown = (event: KeyboardEvent) => {
    if (event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey) return

    // The player stays mounted while another page is shown; that page's container is inert.
    const root = options.root()
    if (!root || root.closest('[inert]')) return
    if (activeDialog()) return

    const target = event.target as HTMLElement
    if (['INPUT', 'SELECT', 'TEXTAREA'].includes(target.tagName) || target.isContentEditable) return

    switch (event.code) {
      case 'Space':
        // Space on a focused control presses that control.
        if (isPressable(target)) return
        event.preventDefault()
        options.togglePlay()
        break
      case 'ArrowRight':
        event.preventDefault()
        options.seekBy(event.shiftKey ? LONG_SEEK_SECONDS : SEEK_SECONDS)
        break
      case 'ArrowLeft':
        event.preventDefault()
        options.seekBy(event.shiftKey ? -LONG_SEEK_SECONDS : -SEEK_SECONDS)
        break
      case 'ArrowUp':
        event.preventDefault()
        options.adjustVolume(VOLUME_STEP)
        break
      case 'ArrowDown':
        event.preventDefault()
        options.adjustVolume(-VOLUME_STEP)
        break
      case 'KeyM':
        event.preventDefault()
        options.toggleMute()
        break
      case 'Escape':
        // A menu elsewhere in the window closes on its own Escape. A held key
        // that has just left fullscreen must not go on to leave the player.
        if (event.repeat || (target !== document.body && !root.contains(target))) return
        if (options.closePanels()) return
        if (!document.fullscreenElement) options.back()
        break
    }
  }

  return {
    attach: () => window.addEventListener('keydown', onKeydown),
    detach: () => window.removeEventListener('keydown', onKeydown),
  }
}
