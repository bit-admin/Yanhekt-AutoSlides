import { deletePlaylist } from '../../composables/coursePlaylists'
import type { CoursePlaylist } from '../../lib/coursePlaylists'
import { dialogStore } from '../../stores/dialogStore'
import { playlistProblemText } from './playlistProblemText'

/** Ask, then delete the playlist: for its sidebar row and its card. */
export async function confirmDeletePlaylist(
  { id, name }: Pick<CoursePlaylist, 'id' | 'name'>,
  t: (key: string, values: Record<string, unknown>) => string,
): Promise<void> {
  const ok = await dialogStore.confirm({
    title: t('playlists.deleteTitle', {}),
    message: t('playlists.deleteHelp', { name }),
    confirmText: t('playlists.delete', {}),
    danger: true,
  })
  const problem = ok ? deletePlaylist(id) : null
  if (problem) await dialogStore.alert({ message: playlistProblemText(problem, t) })
}
