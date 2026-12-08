export type ChatErrorCategory =
  | 'offline'
  | 'dns_or_blocked'
  | 'timeout'
  | 'auth'
  | 'rate_limit'
  | 'model_not_found'
  | 'context_limit'
  | 'local_engine'
  | 'server_error'
  | 'unknown'

export interface ClassifiedChatError {
  category: ChatErrorCategory
  title: string
  message: string
  hint: string
  actionType?: 'retry' | 'provider_settings' | 'local_models' | 'none'
  retryable: boolean
}

export function isLocalProviderName(provider?: string | null): boolean {
  if (!provider) return false
  const p = provider.toLowerCase()
  return p === 'llamacpp' || p === 'llama.cpp' || p === 'mlx' || p === 'ollama'
}

export function isLocalhostUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl)
    const host = parsed.hostname.toLowerCase()
    return (
      host === 'localhost' ||
      host === '127.0.0.1' ||
      host === '::1' ||
      host === '0.0.0.0'
    )
  } catch {
    return (
      rawUrl.includes('127.0.0.1') ||
      rawUrl.includes('localhost')
    )
  }
}

export function extractRawErrorText(error: unknown): string {
  if (error == null) return 'Unknown error'
  if (typeof error === 'string') return error
  if (error instanceof Error) {
    const anyErr = error as Error & {
      responseBody?: unknown
      statusCode?: number
      cause?: unknown
    }
    if (
      typeof anyErr.responseBody === 'string' &&
      anyErr.responseBody.trim().length > 0
    ) {
      try {
        const parsed = JSON.parse(anyErr.responseBody) as {
          error?: { message?: unknown } | string
          message?: unknown
          detail?: unknown
        }
        const inner =
          typeof parsed?.error === 'string'
            ? parsed.error
            : typeof parsed?.error?.message === 'string'
              ? parsed.error.message
              : typeof parsed?.message === 'string'
                ? parsed.message
                : typeof parsed?.detail === 'string'
                  ? parsed.detail
                  : null
        if (inner) return inner
      } catch {
        // Not JSON; keep checking below
      }
    }
    return error.message || String(error)
  }
  if (typeof error === 'object') {
    const obj = error as Record<string, unknown>
    if (typeof obj.message === 'string') return obj.message
    if (typeof obj.error === 'string') return obj.error
    try {
      return JSON.stringify(error)
    } catch {
      return String(error)
    }
  }
  return String(error)
}

export function sanitizeHtmlErrorBody(rawBody: string, status: number): string {
  const lower = rawBody.toLowerCase()
  const isCloudflare =
    lower.includes('cloudflare') || lower.includes('cf-ray')
  if (status === 403 && isCloudflare) {
    return 'Access blocked by Cloudflare/firewall (HTTP 403). Your network, IP region, or proxy/VPN may be restricted.'
  }
  if (status === 403) {
    return 'Access forbidden (HTTP 403). Check your API key permissions, region access, or VPN/proxy.'
  }
  if (status === 502 || status === 503 || status === 504) {
    return isCloudflare
      ? `Gateway error from upstream/Cloudflare (HTTP ${status}). Check your internet or VPN connection and try again.`
      : `Upstream server temporarily unavailable (HTTP ${status}). Try again shortly.`
  }
  const stripped = rawBody
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
  return stripped
    ? `HTTP ${status}: ${stripped.slice(0, 220)}`
    : `Upstream returned HTTP ${status}`
}

export function classifyChatError(
  error: unknown,
  providerName?: string | null
): ClassifiedChatError {
  const raw = extractRawErrorText(error).trim()
  const m = raw.toLowerCase()
  const isLocal = isLocalProviderName(providerName)

  if (
    /no internet|offline|err_internet_disconnected|network is unreachable|network offline/.test(
      m
    ) ||
    (!isLocal && typeof navigator !== 'undefined' && navigator.onLine === false)
  ) {
    return {
      category: 'offline',
      title: 'No internet connection',
      message:
        'Your device appears to be offline, so this cloud model cannot be reached.',
      hint: 'Reconnect to Wi-Fi/internet, or switch to a local offline model in the model selector.',
      actionType: 'local_models',
      retryable: true,
    }
  }

  if (
    /context.?length|context.?size|context.?window|maximum context|exceeds.*context|n_ctx|prompt is too long|too many tokens/.test(
      m
    )
  ) {
    return {
      category: 'context_limit',
      title: 'Context window limit reached',
      message: raw,
      hint: 'Increase context size, start a new conversation, or shorten earlier messages.',
      actionType: 'none',
      retryable: false,
    }
  }

  if (
    isLocal &&
    (/runtime not installed|no running (mlx )?session|failed to start model|failed to start.*server|gguf|not installed|model.*not found|llama-server|crashed|oom|out of memory/.test(
      m
    ))
  ) {
    return {
      category: 'local_engine',
      title: 'Local engine issue',
      message: raw,
      hint: 'Check that the llama.cpp runtime is installed and the model file loads in Model & MCP Manager.',
      actionType: 'local_models',
      retryable: true,
    }
  }

  if (
    /no api key configured|invalid.*api.?key|incorrect api key|unauthorized|authentication|invalid x-api-key|401\b/.test(
      m
    )
  ) {
    return {
      category: 'auth',
      title: 'Authentication / API key error',
      message: raw,
      hint: 'Verify your API key and Base URL in Provider Settings.',
      actionType: 'provider_settings',
      retryable: false,
    }
  }

  if (/403\b|forbidden|permission denied|region|country|not available in your/.test(m)) {
    return {
      category: 'dns_or_blocked',
      title: 'Access restricted or blocked (403)',
      message: raw,
      hint: 'The API endpoint rejected this request (API key permissions, regional block, or firewall). Check your VPN/proxy or API key.',
      actionType: 'provider_settings',
      retryable: true,
    }
  }

  if (
    /429\b|rate.?limit|too many requests|quota|insufficient_quota|credit|billing/.test(
      m
    )
  ) {
    return {
      category: 'rate_limit',
      title: 'Rate limit or quota exceeded',
      message: raw,
      hint: 'Wait a moment and retry, or check your provider quota / add a fallback API key.',
      actionType: 'provider_settings',
      retryable: true,
    }
  }

  if (
    /stalled|timed out|timeout|deadline exceeded|etimedout|504\b/.test(m)
  ) {
    return {
      category: 'timeout',
      title: 'Connection timed out or stalled',
      message: raw,
      hint: isLocal
        ? 'The local model took too long to process the prompt. Try a smaller context or shorter prompt.'
        : 'The remote server did not respond in time (unstable internet, DNS stall, or VPN drop). Check your connection and retry.',
      actionType: isLocal ? 'local_models' : 'retry',
      retryable: true,
    }
  }

  if (
    /dns|failed to lookup|name resolution|could not be resolved|enotfound|econnrefused|econnreset|connection (refused|reset|closed|aborted|failed)|broken pipe|tls|certificate|ssl|handshake|couldn't reach|failed to fetch|networkerror|load failed|error sending request/.test(
      m
    )
  ) {
    return {
      category: isLocal ? 'local_engine' : 'dns_or_blocked',
      title: isLocal ? 'Local model server unreachable' : 'Network connection failed',
      message: raw,
      hint: isLocal
        ? 'The local llama.cpp server could not be reached. Open Model Manager to verify the local engine status.'
        : 'Could not reach the remote endpoint. Check your internet, DNS, VPN/proxy, and the provider Base URL.',
      actionType: isLocal ? 'local_models' : 'provider_settings',
      retryable: true,
    }
  }

  if (/404\b|model.*does not exist|model_not_found|unknown model/.test(m)) {
    return {
      category: 'model_not_found',
      title: 'Model not found',
      message: raw,
      hint: 'The selected model ID may be unavailable or renamed on this provider. Refresh models or pick another model.',
      actionType: isLocal ? 'local_models' : 'provider_settings',
      retryable: false,
    }
  }

  if (/500\b|502\b|503\b|internal server error|bad gateway|service unavailable|overloaded/.test(m)) {
    return {
      category: isLocal ? 'local_engine' : 'server_error',
      title: isLocal ? 'Local engine error' : 'Provider server error',
      message: raw,
      hint: isLocal
        ? 'The local inference server encountered an internal error. Try reloading the model.'
        : 'The remote provider is experiencing temporary issues. Wait a moment and retry.',
      actionType: isLocal ? 'local_models' : 'retry',
      retryable: true,
    }
  }

  return {
    category: 'unknown',
    title: 'Generation failed',
    message: raw,
    hint: isLocal
      ? 'Check local engine logs in Model & MCP Manager if this persists.'
      : 'Check your model settings, API configuration, and internet connection.',
    actionType: 'retry',
    retryable: true,
  }
}
