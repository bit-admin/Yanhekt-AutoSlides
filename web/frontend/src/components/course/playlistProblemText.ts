import type { PlaylistProblem } from '../../composables/coursePlaylists'
import { PLAYLIST_COURSES_MAX, PLAYLIST_NAME_MAX } from '../../lib/coursePlaylists'

/** What the dialog and the playlist page say when a change was not made. */
export function playlistProblemText(problem: PlaylistProblem, t: (key: string, values: Record<string, unknown>) => string): string {
  if (problem === 'name_taken') return t('playlists.nameTaken', {})
  if (problem === 'name_too_long') return t('playlists.nameTooLong', { max: PLAYLIST_NAME_MAX })
  if (problem === 'too_many_courses') return t('playlists.full', { max: PLAYLIST_COURSES_MAX })
  return t('playlists.failed', {})
}
