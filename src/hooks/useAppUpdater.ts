import { useState, useCallback, useEffect } from 'react'
import { getVersion } from '@tauri-apps/api/app'
import { openUrl } from '@tauri-apps/plugin-opener'
import { fetch as httpFetch } from '@tauri-apps/plugin-http'
import { events } from '@/lib/app-events'

const RELEASES_API_URL =
  'https://api.github.com/repos/amirrezamortazavifard/TissueAI/releases/latest'
const RELEASES_PAGE_URL =
  'https://github.com/amirrezamortazavifard/TissueAI/releases/latest'
const REMIND_LATER_KEY = 'tissueai_updater_remind_later'

function compareSemver(remote: string, current: string): number {
  const norm = (v: string) =>
    v
      .replace(/^v/i, '')
      .split(/[-+]/)[0]
      .split('.')
      .map((n) => parseInt(n, 10) || 0)
  const a = norm(remote)
  const b = norm(current)
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    const diff = (a[i] ?? 0) - (b[i] ?? 0)
    if (diff !== 0) return diff
  }
  return 0
}

export interface UpdateInfo {
  version: string
  notes?: string
  pub_date?: string
  downloadUrl?: string
}

export interface UpdateState {
  isUpdateAvailable: boolean
  updateInfo: UpdateInfo | null
  isDownloading: boolean
  downloadProgress: number
  downloadedBytes: number
  totalBytes: number
  remindMeLater: boolean
}

export const useAppUpdater = () => {
  const [updateState, setUpdateState] = useState<UpdateState>(() => {
    const dismissed = localStorage.getItem(REMIND_LATER_KEY) === 'true'
    return {
      isUpdateAvailable: false,
      updateInfo: null,
      isDownloading: false,
      downloadProgress: 0,
      downloadedBytes: 0,
      totalBytes: 0,
      remindMeLater: dismissed,
    }
  })

  useEffect(() => {
    const handleUpdateStateSync = (newState?: unknown) => {
      setUpdateState((prev) => ({
        ...prev,
        ...(newState as Partial<UpdateState>),
      }))
    }

    events.on('onAppUpdateStateSync', handleUpdateStateSync)

    return () => {
      events.off('onAppUpdateStateSync', handleUpdateStateSync)
    }
  }, [])

  const syncStateToOtherInstances = useCallback(
    (partialState: Partial<UpdateState>) => {
      events.emit('onAppUpdateStateSync', partialState)
    },
    []
  )

  const checkForUpdate = useCallback(
    async (resetRemindMeLater = false): Promise<boolean> => {
      try {
        if (resetRemindMeLater) {
          localStorage.removeItem(REMIND_LATER_KEY)
        }
        const currentVersion = await getVersion().catch(() => '1.0.1')
        const resp = await httpFetch(RELEASES_API_URL, {
          headers: { Accept: 'application/vnd.github+json' },
        })
        if (!resp.ok) return false
        const data = (await resp.json()) as {
          tag_name?: string
          body?: string
          published_at?: string
          html_url?: string
        }
        const remoteVersion = (data.tag_name || '').replace(/^v/i, '')
        if (remoteVersion && compareSemver(remoteVersion, currentVersion) > 0) {
          const patch: Partial<UpdateState> = {
            isUpdateAvailable: true,
            updateInfo: {
              version: remoteVersion,
              notes: data.body,
              pub_date: data.published_at,
              downloadUrl: data.html_url || RELEASES_PAGE_URL,
            },
            remindMeLater: resetRemindMeLater ? false : updateState.remindMeLater,
          }
          setUpdateState((prev) => ({ ...prev, ...patch }))
          syncStateToOtherInstances(patch)
          return true
        }
        const upToDate: Partial<UpdateState> = {
          isUpdateAvailable: false,
          updateInfo: null,
          ...(resetRemindMeLater ? { remindMeLater: false } : {}),
        }
        setUpdateState((prev) => ({ ...prev, ...upToDate }))
        syncStateToOtherInstances(upToDate)
        return false
      } catch {
        return false
      }
    },
    [syncStateToOtherInstances, updateState.remindMeLater]
  )

  const downloadUpdate = useCallback(async (): Promise<void> => {
    const url = updateState.updateInfo?.downloadUrl || RELEASES_PAGE_URL
    await openUrl(url).catch(() => window.open(url, '_blank'))
  }, [updateState.updateInfo])

  const installUpdate = useCallback(async (): Promise<void> => {
    const url = updateState.updateInfo?.downloadUrl || RELEASES_PAGE_URL
    await openUrl(url).catch(() => window.open(url, '_blank'))
  }, [updateState.updateInfo])

  const remindMeLater = useCallback((): void => {
    localStorage.setItem(REMIND_LATER_KEY, 'true')
    setUpdateState((prev) => ({ ...prev, remindMeLater: true }))
    syncStateToOtherInstances({ remindMeLater: true })
  }, [syncStateToOtherInstances])

  return {
    updateState,
    syncStateToOtherInstances,
    checkForUpdate,
    downloadUpdate,
    installUpdate,
    remindMeLater,
  }
}
