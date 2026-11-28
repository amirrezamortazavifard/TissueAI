import { invoke } from '@tauri-apps/api/core'
import { getProviderTitle } from '@/constants/providers'
import type { ModelProvider } from '@/types'

export const API_KEY_FALLBACKS_SETTING_KEY = 'api-key-fallbacks'
export const API_KEY_MASK =
  '\u2022\u2022\u2022\u2022\u2022\u2022\u2022\u2022\u2022\u2022\u2022\u2022\u2022\u2022\u2022\u2022'

export function isMaskedApiKey(value?: string): boolean {
  return !!value && value.trim().startsWith('\u2022')
}

export function hasInvalidHeaderChars(value: string): boolean {
  return /[^\x20-\x7E]/.test(value)
}

export function serializeApiKeyFallbacks(fallbacks: string[]): string {
  return fallbacks.map((k) => k.trim()).filter((k) => k.length > 0).join('\n')
}

export function parseApiKeyFallbacks(value: unknown): string[] {
  if (typeof value !== 'string' || value.length === 0) return []
  return value
    .split(/\r?\n/)
    .map((k) => k.trim())
    .filter((k) => k.length > 0)
}

/**
 * Ordered API keys for a remote provider: primary `api_key` first, then `api_key_fallbacks`.
 */
export function providerRemoteApiKeyChain(provider: {
  api_key?: string
  api_key_fallbacks?: string[]
}): string[] {
  const primary = provider.api_key?.trim()
  const fallbacks = (provider.api_key_fallbacks ?? [])
    .map((k) => String(k).trim())
    .filter((k) => k.length > 0)
  const ordered = [...(primary ? [primary] : []), ...fallbacks]
  const seen = new Set<string>()
  return ordered.filter((k) => {
    if (seen.has(k)) return false
    seen.add(k)
    return true
  })
}

export function providerHasRemoteApiKeys(provider: {
  api_key?: string
  api_key_fallbacks?: string[]
}): boolean {
  return providerRemoteApiKeyChain(provider).length > 0
}

/**
 * Resolves the plaintext API key for a provider: uses in-memory value when unmasked,
 * or fetches the real secret from the Rust OS keyring when masked (`\u2022...`) or empty.
 */
export async function resolveProviderApiKey(provider: {
  provider: string
  api_key?: string
  api_key_fallbacks?: string[]
}): Promise<string | null> {
  const raw = providerRemoteApiKeyChain(provider)[0]
  if (raw && !isMaskedApiKey(raw)) {
    return raw
  }
  try {
    const resolved = await invoke<string | null>('llm_resolve_api_key', {
      providerId: provider.provider,
    })
    return resolved?.trim() || null
  } catch {
    return null
  }
}

/**
 * Persists a plaintext API key cleanly to the Rust OS keyring (skips masked placeholders).
 */
export async function saveProviderKeyToKeyring(
  provider: ModelProvider,
  plaintextKey: string
): Promise<void> {
  const trimmed = plaintextKey.trim()
  if (!trimmed || isMaskedApiKey(trimmed)) return

  await invoke('llm_save_api_provider', {
    provider: {
      id: provider.provider,
      provider_id: provider.provider,
      name: getProviderTitle(provider.provider),
      base_url: provider.base_url ?? '',
      api_key: trimmed,
      api_keys: (provider.api_key_fallbacks ?? []).filter(
        (k) => k && !isMaskedApiKey(k)
      ),
      custom_headers: provider.custom_header ?? [],
      api_type: provider.api_type ?? null,
      selected_model: provider.models?.[0]?.id ?? '',
      created_at: Date.now(),
      is_active: provider.active ?? true,
    },
  })
}
