import { computed, ref } from 'vue'
import { localeTag } from '@shared/i18n'
import type { IntranetDomainTest, IntranetMapping, IntranetTestMeta, NetworkInterfaceInfo } from './settingsTypes'
import { configStore } from '@shared/services/configStore'
import { createLogger } from '@shared/utils/logger'
import { followOutsideChange } from './followOutsideChange'
import type { ProxyMode } from '@common/types'
import { parseProxyUrl } from '@common/proxyUrl'
const log = createLogger('NetworkSettings')

export interface UseNetworkSettingsOptions {
  t?: (key: string) => string
}

export function useNetworkSettings(options: UseNetworkSettingsOptions = {}) {
  const { t } = options

  const intranetMappings = ref<{ [domain: string]: IntranetMapping }>({})
  const expandedMappings = ref<{ [domain: string]: boolean }>({})

  // ---- Test Addresses (display only; nothing here is saved) -----------------
  const intranetTests = ref<{ [domain: string]: IntranetDomainTest }>({})
  const intranetTesting = ref(false)
  const intranetTestMeta = ref<IntranetTestMeta | null>(null)

  /** Long enough for the row placeholders to be seen; on campus the answers take ~30ms. */
  const MIN_TEST_MS = 450
  const pause = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms))

  const testIntranetAddresses = async () => {
    if (intranetTesting.value) return
    intranetTesting.value = true
    const settle = pause(MIN_TEST_MS)
    const waiting = (domains: string[]) =>
      Object.fromEntries(domains.map((domain) => [domain, { pending: true, results: [] }]))
    intranetTests.value = waiting(Object.keys(intranetMappings.value))

    try {
      // Ask the campus DNS again first, so the list tested is the current one.
      const { status, mappings } = await window.electronAPI.intranet.refresh()
      intranetMappings.value = mappings
      intranetTests.value = waiting(Object.keys(mappings))
      intranetTestMeta.value = {
        resolvedByCampusDns: status.resolvedByCampusDns,
        interfaceIp: status.interfaceIp,
        at: new Date().toLocaleTimeString(localeTag()),
      }

      // One call per domain, so each row fills in as soon as its own addresses answer.
      await Promise.all(Object.keys(mappings).map(async (domain) => {
        let results: IntranetDomainTest['results'] = []
        try {
          results = await window.electronAPI.intranet.probeDomain(domain)
        } catch (error) {
          log.error(`Failed to test ${domain}:`, error)
        }
        await settle
        intranetTests.value[domain] = { pending: false, results }
      }))
    } catch (error) {
      log.error('Failed to test intranet addresses:', error)
      intranetTests.value = {}
    } finally {
      intranetTesting.value = false
    }
  }

  const availableNetworkInterfaces = ref<NetworkInterfaceInfo[]>([])
  const intranetInterfaceIp = ref<string>('')
  const tempIntranetInterfaceIp = ref<string>('')
  const intranetInterfaceWarning = ref<string | null>(null)

  // ---- Anonymous requests (buffered; applied on Save) -----------------------
  const preferAnonymousApiRequests = ref(false)
  const tempPreferAnonymousApiRequests = ref(false)
  // The command line can change the interface (`autoslides config intranet_interface`).
  followOutsideChange(() => configStore.intranetInterfaceIp ?? '', tempIntranetInterfaceIp)

  // ---- Proxy (buffered; applied on Save) -------------------------------------
  const proxyCampusMode = ref<ProxyMode>('direct')
  const proxyOtherMode = ref<ProxyMode>('system')
  const proxyCustomUrl = ref('')
  const tempProxyCampusMode = ref<ProxyMode>('direct')
  const tempProxyOtherMode = ref<ProxyMode>('system')
  const tempProxyCustomUrl = ref('')
  /** Some group is set to Custom. */
  const proxyCustomInUse = computed(() => tempProxyCampusMode.value === 'custom' || tempProxyOtherMode.value === 'custom')
  /** The address does not parse; requests in a Custom group then connect directly. */
  const proxyCustomUrlInvalid = computed(() => proxyCustomInUse.value && parseProxyUrl(tempProxyCustomUrl.value) === null)

  const loadIntranetMappings = async () => {
    try {
      const mappings = await window.electronAPI.intranet.getMappings()
      intranetMappings.value = mappings
    } catch (error) {
      log.error('Failed to load intranet mappings:', error)
    }
  }

  const loadNetworkInterfaces = async () => {
    try {
      const list = await window.electronAPI.intranet.getNetworkInterfaces()
      availableNetworkInterfaces.value = list ?? []
    } catch (error) {
      log.error('Failed to load network interfaces:', error)
      availableNetworkInterfaces.value = []
    }
  }

  const refreshNetworkInterfaces = async () => {
    await loadNetworkInterfaces()
  }

  const loadIntranetInterfaceIp = async () => {
    try {
      const ip = await window.electronAPI.intranet.getInterfaceIp()
      intranetInterfaceIp.value = ip ?? ''
      tempIntranetInterfaceIp.value = intranetInterfaceIp.value
    } catch (error) {
      log.error('Failed to load intranet interface IP:', error)
    }
  }

  const loadFromConfig = () => {
    const cfg = configStore
    preferAnonymousApiRequests.value = !!cfg.preferAnonymousApiRequests
    proxyCampusMode.value = cfg.proxyCampusMode ?? 'direct'
    proxyOtherMode.value = cfg.proxyOtherMode ?? 'system'
    proxyCustomUrl.value = cfg.proxyCustomUrl ?? ''
  }

  const load = async () => {
    loadFromConfig()
    resetTemp()
    await Promise.all([
      loadIntranetMappings(),
      loadNetworkInterfaces(),
      loadIntranetInterfaceIp()
    ])
  }

  const save = async () => {
    if (tempPreferAnonymousApiRequests.value !== preferAnonymousApiRequests.value) {
      await window.electronAPI.config.setPreferAnonymousApiRequests(
        tempPreferAnonymousApiRequests.value
      )
      preferAnonymousApiRequests.value = tempPreferAnonymousApiRequests.value
    }

    if (
      tempProxyCampusMode.value !== proxyCampusMode.value ||
      tempProxyOtherMode.value !== proxyOtherMode.value ||
      tempProxyCustomUrl.value.trim() !== proxyCustomUrl.value
    ) {
      // Plain strings only: IPC cannot clone a Vue proxy.
      const cfg = await window.electronAPI.config.setProxySettings({
        campus: tempProxyCampusMode.value,
        other: tempProxyOtherMode.value,
        customUrl: String(tempProxyCustomUrl.value),
      })
      proxyCampusMode.value = cfg.proxyCampusMode
      proxyOtherMode.value = cfg.proxyOtherMode
      proxyCustomUrl.value = cfg.proxyCustomUrl
      tempProxyCustomUrl.value = cfg.proxyCustomUrl
    }

    if (tempIntranetInterfaceIp.value !== intranetInterfaceIp.value) {
      const resp = await window.electronAPI.intranet.setInterfaceIp(
        tempIntranetInterfaceIp.value === '' ? null : tempIntranetInterfaceIp.value
      )
      intranetInterfaceIp.value = tempIntranetInterfaceIp.value
      intranetInterfaceWarning.value = resp?.warning ?? null
    } else {
      intranetInterfaceWarning.value = null
    }
  }

  const resetTemp = () => {
    tempIntranetInterfaceIp.value = intranetInterfaceIp.value
    intranetInterfaceWarning.value = null
    tempPreferAnonymousApiRequests.value = preferAnonymousApiRequests.value
    tempProxyCampusMode.value = proxyCampusMode.value
    tempProxyOtherMode.value = proxyOtherMode.value
    tempProxyCustomUrl.value = proxyCustomUrl.value
  }

  const toggleMappingExpanded = (domain: string) => {
    expandedMappings.value[domain] = !expandedMappings.value[domain]
  }

  const getStrategyDisplayName = (strategy?: string) => {
    const translate = t || ((key: string) => key)
    switch (strategy) {
      case 'round_robin':
        return translate('advanced.roundRobin')
      case 'random':
        return translate('advanced.random')
      case 'first_available':
        return translate('advanced.firstAvailable')
      default:
        return strategy || translate('advanced.roundRobin')
    }
  }

  return {
    intranetMappings,
    expandedMappings,
    intranetTests,
    intranetTesting,
    intranetTestMeta,
    testIntranetAddresses,
    availableNetworkInterfaces,
    intranetInterfaceIp,
    tempIntranetInterfaceIp,
    intranetInterfaceWarning,

    tempPreferAnonymousApiRequests,
    tempProxyCampusMode,
    tempProxyOtherMode,
    tempProxyCustomUrl,
    proxyCustomInUse,
    proxyCustomUrlInvalid,

    load,
    save,
    resetTemp,

    loadIntranetMappings,
    refreshNetworkInterfaces,
    toggleMappingExpanded,
    getStrategyDisplayName
  }
}

export type UseNetworkSettingsReturn = ReturnType<typeof useNetworkSettings>
