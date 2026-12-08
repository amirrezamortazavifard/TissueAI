import type {
  ServiceHub,
  ServiceHubMessages,
  ServiceHubThreads,
  ServiceHubModels,
  ServiceHubProviders,
  ServiceHubDialog,
  ServiceHubRag,
  ServiceHubMcp,
  ServiceHubUploads,
  ServiceHubProjects,
} from '@/types'
import type { Thread, ThreadMessage } from '@/types/core'
import type { ThreadFolder } from '@/services/projects/types'
import { getLoadedModels } from '@/lib/llamacpp-session'
import { useModelProvider } from '@/hooks/useModelProvider'
import { resolveProviderApiKey } from '@/lib/provider-api-keys'
import type { ModelProvider } from '@/types'
import { invoke } from '@tauri-apps/api/core'
import { open as openTauriDialog } from '@tauri-apps/plugin-dialog'
import { fetch as httpFetch } from '@tauri-apps/plugin-http'

// ═══════════════════════════════════════════════════════════════════
// Default ServiceHub - provides no-op/local implementations
// Replace with real backend implementations when available
// ═══════════════════════════════════════════════════════════════════

const STORAGE_PREFIX = 'tissueai_'

function loadFromStorage<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(STORAGE_PREFIX + key)
    return raw ? JSON.parse(raw) : fallback
  } catch {
    return fallback
  }
}

function saveToStorage(key: string, value: unknown): void {
  try {
    localStorage.setItem(STORAGE_PREFIX + key, JSON.stringify(value))
  } catch (e) {
    console.warn('Failed to save to storage:', e)
  }
}

// ═══════════════════════════════════════════════════════════════════
// Messages Service
// ═══════════════════════════════════════════════════════════════════

const messagesService: ServiceHubMessages = {
  async fetchMessages(threadId: string): Promise<ThreadMessage[]> {
    return loadFromStorage<ThreadMessage[]>(`messages_${threadId}`, [])
  },

  async createMessage(message: ThreadMessage): Promise<ThreadMessage> {
    const messages = loadFromStorage<ThreadMessage[]>(
      `messages_${message.thread_id}`,
      []
    )
    messages.push(message)
    saveToStorage(`messages_${message.thread_id}`, messages)
    return message
  },

  async modifyMessage(message: ThreadMessage): Promise<ThreadMessage> {
    const messages = loadFromStorage<ThreadMessage[]>(
      `messages_${message.thread_id}`,
      []
    )
    const idx = messages.findIndex((m) => m.id === message.id)
    if (idx >= 0) messages[idx] = message
    else messages.push(message)
    saveToStorage(`messages_${message.thread_id}`, messages)
    return message
  },

  async deleteMessage(threadId: string, messageId: string): Promise<void> {
    const messages = loadFromStorage<ThreadMessage[]>(
      `messages_${threadId}`,
      []
    )
    const filtered = messages.filter((m) => m.id !== messageId)
    saveToStorage(`messages_${threadId}`, filtered)
  },
}

// ═══════════════════════════════════════════════════════════════════
// Threads Service
// ═══════════════════════════════════════════════════════════════════

const threadsService: ServiceHubThreads = {
  async createThread(
    modelOrThreadId: string | { id: string; provider: string },
    title: string,
    assistant?: unknown,
    projectMetadata?: { id: string; name: string; updated_at: number },
    model?: { id: string; provider?: string }
  ): Promise<Thread> {
    const threadId = typeof modelOrThreadId === 'string' ? modelOrThreadId : modelOrThreadId.id
    const rawModel =
      model ??
      (typeof modelOrThreadId === 'object' ? modelOrThreadId : undefined)
    const resolvedModel = rawModel
      ? { id: rawModel.id, provider: rawModel.provider ?? '' }
      : undefined
    const thread: Thread = {
      id: threadId,
      object: 'thread',
      title,
      model: resolvedModel,
      assistants: assistant ? [assistant as any] : [],
      created: Date.now(),
      updated: Date.now(),
      metadata: {
        ...(resolvedModel ? { model: resolvedModel } : {}),
        ...(projectMetadata ? { project: projectMetadata } : {}),
      },
    }
    const threads = loadFromStorage<Thread[]>('threads', [])
    threads.unshift(thread)
    saveToStorage('threads', threads)
    return thread
  },

  async updateThread(
    threadId: string,
    data: Partial<Thread>
  ): Promise<Thread> {
    const threads = loadFromStorage<Thread[]>('threads', [])
    const idx = threads.findIndex((t) => t.id === threadId)
    if (idx >= 0) {
      threads[idx] = { ...threads[idx], ...data, updated: Date.now() }
      saveToStorage('threads', threads)
      return threads[idx]
    } else {
      const newThread: Thread = {
        id: threadId,
        object: 'thread',
        title: data.title || 'New Thread',
        assistants: data.assistants || [],
        created: Date.now(),
        updated: Date.now(),
        ...data,
      }
      threads.unshift(newThread)
      saveToStorage('threads', threads)
      return newThread
    }
  },

  async deleteThread(threadId: string): Promise<void> {
    const threads = loadFromStorage<Thread[]>('threads', [])
    saveToStorage(
      'threads',
      threads.filter((t) => t.id !== threadId)
    )
    localStorage.removeItem(STORAGE_PREFIX + `messages_${threadId}`)
  },

  async getThreads(): Promise<Thread[]> {
    return loadFromStorage<Thread[]>('threads', [])
  },
}

// ═══════════════════════════════════════════════════════════════════
// Models Service
// ═══════════════════════════════════════════════════════════════════

let startingLocalModelPromise: Promise<void> | null = null

const modelsService: ServiceHubModels = {
  async startModel(provider, modelId): Promise<void> {
    if (provider?.provider !== 'llamacpp') return
    if (startingLocalModelPromise) {
      await startingLocalModelPromise
    }

    const runStart = async () => {
      const installed = await invoke<
        Array<{ id?: string; name: string; path: string; size_bytes?: number }>
      >('llm_list_installed_models').catch(() => [])

      const target = installed.find(
        (m) => m.id === modelId || m.name === modelId || m.path === modelId
      )
      if (!target) {
        throw new Error(
          `Local model "${modelId}" was not found. Download or select an installed model in Model & MCP Manager.`
        )
      }

      const [status, cfg] = await Promise.all([
        invoke<{ type?: string; message?: string }>('llm_get_server_status').catch(() => ({
          type: 'stopped',
        })),
        invoke<{ selected_model?: string | null }>('llm_get_config').catch(() => ({
          selected_model: null,
        })),
      ])

      if (status?.type === 'running' && cfg?.selected_model === target.path) {
        return
      }

      const rt = await invoke<{ installed?: boolean; server_binary?: string | null }>(
        'llm_get_runtime_info'
      ).catch(() => ({ installed: false, server_binary: null }))

      if (!rt?.installed || !rt?.server_binary) {
        throw new Error(
          'llama.cpp runtime is not installed. Install it in Model & MCP Manager -> Local Engine.'
        )
      }

      if (status?.type === 'running' || status?.type === 'starting') {
        await invoke('llm_stop_server').catch(() => { })
      }

      await invoke('llm_set_selected_model', { modelPath: target.path })
      const suggested = await invoke<Record<string, unknown>>('llm_suggest_server_config', {
        modelPath: target.path,
        modelSizeMb: Math.max(1, Math.round((target.size_bytes ?? 0) / (1024 * 1024))),
      })
      await invoke('llm_start_server', { config: suggested })

      for (let i = 0; i < 120; i++) {
        const cur = await invoke<{ type?: string; message?: string }>(
          'llm_get_server_status'
        ).catch((): { type?: string; message?: string } => ({ type: 'stopped' }))
        if (cur?.type === 'running') return
        if (cur?.type === 'error') {
          throw new Error(cur.message || `Failed to start local server for ${target.name}`)
        }
        await new Promise((r) => setTimeout(r, 500))
      }
      throw new Error(`Timed out waiting for local llama.cpp server to start ${target.name}`)
    }

    startingLocalModelPromise = runStart().finally(() => {
      startingLocalModelPromise = null
    })
    await startingLocalModelPromise
  },

  async reloadModel(provider, modelId): Promise<void> {
    if (provider?.provider !== 'llamacpp') return
    await invoke('llm_stop_server').catch(() => { })
    await this.startModel(provider, modelId)
  },

  async updateModelSettings(
    modelId: string,
    settings: Record<string, unknown>
  ): Promise<void> {
    const all = loadFromStorage<Record<string, Record<string, unknown>>>('model_settings', {})
    all[modelId] = { ...(all[modelId] || {}), ...settings }
    saveToStorage('model_settings', all)
  },

  async stopModel(_modelId: string): Promise<void> {
    await invoke('llm_stop_server').catch(() => { })
  },

  async getActiveModels(): Promise<string[]> {
    return getLoadedModels()
  },

  async fetchModels() {
    try {
      const models = await invoke<Array<{ id?: string; name: string; path: string; size_bytes?: number }>>(
        'llm_list_installed_models'
      )
      return models.map((m) => ({
        id: m.id || m.name,
        providerId: 'llamacpp',
        sizeBytes: m.size_bytes ?? null,
      }))
    } catch {
      return []
    }
  },

  async getMtpInfo() {
    return { mtp_layers: 0, mtp: false }
  },

  async updateMtpSettings() {
    // Not supported by current local runtime config
  },

  async pauseDownload(modelId: string) {
    await invoke('llm_abort_download', { filename: modelId }).catch(() => { })
  },

  async pullModelWithMetadata() {
    // Model downloads are initiated via BrowseTab -> llm_download_model
  },

  async abortDownload(name: string) {
    await invoke('llm_abort_download', { filename: name }).catch(() => { })
  },
}

// ═══════════════════════════════════════════════════════════════════
// Providers Service
// ═══════════════════════════════════════════════════════════════════

const providersService: ServiceHubProviders = {
  async updateSettings(providerId, settings) {
    useModelProvider.getState().updateProvider(providerId, { settings })
  },
  async fetchModelsFromProvider(provider: ModelProvider): Promise<string[]> {
    if (!provider.base_url) return []
    const url = provider.base_url.replace(/\/+$/, '') + '/models'
    const headers: Record<string, string> = { 'Content-Type': 'application/json' }
    const resolvedKey = await resolveProviderApiKey(provider)
    if (resolvedKey) {
      headers['Authorization'] = `Bearer ${resolvedKey}`
    }
    const res = await httpFetch(url, { method: 'GET', headers })
    if (!res.ok) {
      throw new Error(`Failed to fetch models: HTTP ${res.status}`)
    }
    const body = (await res.json()) as { data?: Array<{ id: string }> }
    return (body.data ?? []).map((m) => m.id)
  },
}

// ═══════════════════════════════════════════════════════════════════
// Dialog Service
// ═══════════════════════════════════════════════════════════════════

const dialogService: ServiceHubDialog = {
  async open(options: {
    multiple?: boolean
    filters?: Array<{ name: string; extensions: string[] }>
  }): Promise<string | string[] | null> {
    try {
      const selected = await openTauriDialog({
        multiple: options.multiple ?? false,
        filters: options.filters,
      })
      if (selected) return selected as string | string[]
    } catch {
      // Fallback to browser file input when running outside Tauri webview
    }
    return new Promise((resolve) => {
      const input = document.createElement('input')
      input.type = 'file'
      input.multiple = options.multiple ?? false
      if (options.filters?.length) {
        const accept = options.filters
          .flatMap((f) => f.extensions.map((e) => `.${e}`))
          .join(',')
        input.accept = accept
      }
      input.onchange = () => {
        if (!input.files || input.files.length === 0) {
          resolve(null)
          return
        }
        const paths = Array.from(input.files).map((f) => f.name)
        resolve(options.multiple ? paths : paths[0])
      }
      input.oncancel = () => resolve(null)
      input.click()
    })
  },
}

// ═══════════════════════════════════════════════════════════════════
// Events Service (in-memory emitter; the Rust backend may dispatch into it)
// ═══════════════════════════════════════════════════════════════════

const eventListeners = new Map<string, Set<(data?: unknown) => void>>()

const eventsService = {
  async listen(
    event: string,
    callback: (data?: unknown) => void
  ): Promise<() => void> {
    let set = eventListeners.get(event)
    if (!set) {
      set = new Set()
      eventListeners.set(event, set)
    }
    set.add(callback)
    return () => {
      set.delete(callback)
      if (set.size === 0) eventListeners.delete(event)
    }
  },
}

/** Dispatch a system event to local listeners (used by the Rust bridge). */
export function dispatchSystemEvent(event: string, data?: unknown): void {
  eventListeners.get(event)?.forEach((cb) => cb(data))
}

// ═══════════════════════════════════════════════════════════════════
// RAG Service (Local Chunk Store + Retrieval + Optional Local Embeddings)
// ═══════════════════════════════════════════════════════════════════

interface RagChunk {
  id: string
  scopeKey: string
  docName: string
  text: string
}

const RAG_CHUNKS_KEY = 'rag_chunks'

function splitTextChunks(text: string, chunkSize = 1000, overlap = 150): string[] {
  const clean = text.trim()
  if (!clean) return []
  const chunks: string[] = []
  let i = 0
  while (i < clean.length) {
    chunks.push(clean.slice(i, i + chunkSize))
    if (i + chunkSize >= clean.length) break
    i += Math.max(200, chunkSize - overlap)
  }
  return chunks
}

function scoreChunk(query: string, text: string): number {
  const terms = query
    .toLowerCase()
    .split(/[^a-z0-9_\u0600-\u06ff]+/)
    .filter((w) => w.length > 1)
  if (terms.length === 0) return 0
  const hay = text.toLowerCase()
  let hits = 0
  for (const term of terms) {
    if (hay.includes(term)) hits += 1
  }
  return hits / terms.length
}

const ragService: ServiceHubRag = {
  async getTools() {
    return [
      {
        name: 'retrieve',
        description: 'Search indexed document attachments for passages relevant to a query.',
        inputSchema: {
          type: 'object',
          properties: {
            query: { type: 'string', description: 'Search query or keywords' },
          },
          required: ['query'],
        },
      },
      {
        name: 'list_attachments',
        description: 'List indexed document attachments available in this thread or project.',
        inputSchema: {
          type: 'object',
          properties: {},
        },
      },
    ]
  },

  async getToolNames() {
    return ['retrieve', 'list_attachments']
  },

  async callTool(params) {
    const scopeKey =
      params.scope === 'project' && params.projectId
        ? `project:${params.projectId}`
        : `thread:${params.threadId}`
    const chunks = loadFromStorage<RagChunk[]>(RAG_CHUNKS_KEY, []).filter(
      (c) => c.scopeKey === scopeKey
    )

    if (params.toolName === 'list_attachments') {
      const names = [...new Set(chunks.map((c) => c.docName))]
      return {
        content: names.length > 0 ? names.join('\n') : 'No indexed attachments in this scope.',
      }
    }

    if (params.toolName === 'retrieve') {
      const args = (params.arguments ?? {}) as { query?: string }
      const query = String(args.query ?? '').trim()
      if (!query) return { content: 'Please provide a search query.' }
      const ranked = chunks
        .map((c) => ({ chunk: c, score: scoreChunk(query, c.text) }))
        .filter((r) => r.score > 0)
        .sort((a, b) => b.score - a.score)
        .slice(0, 5)
      if (ranked.length === 0) {
        return { content: 'No matching passages found in indexed attachments.' }
      }
      return {
        content: ranked
          .map(
            (r, idx) =>
              `[${idx + 1}] ${r.chunk.docName} (relevance ${(r.score * 100).toFixed(0)}%):\n${r.chunk.text}`
          )
          .join('\n\n---\n\n'),
      }
    }

    return { error: `Unknown RAG tool: ${params.toolName}` }
  },

  async parseDocument(path: string, _fileType?: string) {
    try {
      const content = await invoke<string>('read_text_file', { path })
      return content
    } catch {
      return undefined
    }
  },

  async embed(texts: string[]) {
    if (!texts.length) return []
    try {
      const srv = await invoke<{ type: string; port?: number }>('llm_get_server_status')
      if (srv.type === 'running' && srv.port) {
        const res = await httpFetch(`http://127.0.0.1:${srv.port}/v1/embeddings`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ input: texts }),
        })
        if (res.ok) {
          const json = (await res.json()) as { data?: Array<{ embedding: number[] }> }
          if (json.data) return json.data.map((d) => d.embedding)
        }
      }
    } catch {
      // Fallback below when local embedding endpoint is inactive
    }
    return texts.map((t) => {
      const vec = new Array<number>(64).fill(0)
      for (let i = 0; i < t.length; i++) {
        vec[t.charCodeAt(i) % 64] += 1
      }
      const norm = Math.hypot(...vec) || 1
      return vec.map((v) => v / norm)
    })
  },
}

// ═══════════════════════════════════════════════════════════════════
// MCP Service
// ═══════════════════════════════════════════════════════════════════

const mcpService: ServiceHubMcp = {
  async getTools() {
    try {
      return await invoke<Array<{ name: string; description: string; inputSchema: unknown; server?: string }>>('mcp_get_tools')
    } catch {
      return []
    }
  },

  async getToolsForServers(serverNames: string[]) {
    try {
      return await invoke<Array<{ name: string; description: string; inputSchema: unknown; server?: string }>>('mcp_get_tools_for_servers', { serverNames })
    } catch {
      return []
    }
  },

  async updateMCPConfig(configs: string) {
    await invoke('mcp_update_config', { configs })
  },

  async callTool(params) {
    try {
      const res = await invoke<{ content?: unknown; error?: string; isError?: boolean }>('mcp_call_tool', {
        toolName: params.toolName,
        arguments: params.arguments,
      })
      return { content: res.content, error: res.error }
    } catch (e) {
      return { error: String(e) }
    }
  },
}

// ═══════════════════════════════════════════════════════════════════
// Uploads Service
// ═══════════════════════════════════════════════════════════════════

const uploadsService: ServiceHubUploads = {
  async ingestImage(_threadId: string, _image: unknown) {
    return { id: crypto.randomUUID() }
  },

  async ingestFileAttachment(threadId: string, doc: unknown) {
    const d = (doc ?? {}) as { name?: string; path?: string; size?: number; inlineContent?: string }
    const text =
      d.inlineContent || (d.path ? await ragService.parseDocument?.(d.path) : undefined) || ''
    const chunks = splitTextChunks(text)
    if (chunks.length > 0) {
      const existing = loadFromStorage<RagChunk[]>(RAG_CHUNKS_KEY, [])
      const scopeKey = `thread:${threadId}`
      const docName = d.name || d.path || 'Document'
      const appended = chunks.map((chunkText, i) => ({
        id: `${docName}_${i}_${crypto.randomUUID()}`,
        scopeKey,
        docName,
        text: chunkText,
      }))
      saveToStorage(RAG_CHUNKS_KEY, [...existing, ...appended])
    }
    return { id: crypto.randomUUID(), size: d.size ?? text.length, chunkCount: chunks.length }
  },

  async ingestFileAttachmentForProject(projectId: string, doc: unknown) {
    const d = (doc ?? {}) as { name?: string; path?: string; size?: number; inlineContent?: string }
    const text =
      d.inlineContent || (d.path ? await ragService.parseDocument?.(d.path) : undefined) || ''
    const chunks = splitTextChunks(text)
    if (chunks.length > 0) {
      const existing = loadFromStorage<RagChunk[]>(RAG_CHUNKS_KEY, [])
      const scopeKey = `project:${projectId}`
      const docName = d.name || d.path || 'Document'
      const appended = chunks.map((chunkText, i) => ({
        id: `${docName}_${i}_${crypto.randomUUID()}`,
        scopeKey,
        docName,
        text: chunkText,
      }))
      saveToStorage(RAG_CHUNKS_KEY, [...existing, ...appended])
    }
    return { id: crypto.randomUUID(), size: d.size ?? text.length, chunkCount: chunks.length }
  },
}

// ═══════════════════════════════════════════════════════════════════
// Projects Service
// ═══════════════════════════════════════════════════════════════════

const PROJECTS_STORAGE_KEY = 'thread-folders'

const projectsService: ServiceHubProjects = {
  async getProjects() {
    return loadFromStorage<ThreadFolder[]>(PROJECTS_STORAGE_KEY, [])
  },

  async addProject(name, assistantId) {
    const projects = loadFromStorage<ThreadFolder[]>(PROJECTS_STORAGE_KEY, [])
    const folder: ThreadFolder = {
      id: crypto.randomUUID(),
      name,
      updated_at: Date.now(),
      assistantId,
    }
    projects.unshift(folder)
    saveToStorage(PROJECTS_STORAGE_KEY, projects)
    return folder
  },

  async updateProject(id, name, assistantId) {
    const projects = loadFromStorage<ThreadFolder[]>(PROJECTS_STORAGE_KEY, [])
    const idx = projects.findIndex((p) => p.id === id)
    if (idx === -1) return
    projects[idx] = { ...projects[idx], name, assistantId, updated_at: Date.now() }
    saveToStorage(PROJECTS_STORAGE_KEY, projects)
  },

  async deleteProject(id) {
    const projects = loadFromStorage<ThreadFolder[]>(PROJECTS_STORAGE_KEY, [])
    saveToStorage(
      PROJECTS_STORAGE_KEY,
      projects.filter((p) => p.id !== id)
    )
  },

  async getProjectById(id) {
    const projects = loadFromStorage<ThreadFolder[]>(PROJECTS_STORAGE_KEY, [])
    return projects.find((p) => p.id === id)
  },

  async setProjects(projects) {
    saveToStorage(PROJECTS_STORAGE_KEY, projects)
  },
}

// ═══════════════════════════════════════════════════════════════════
// Default ServiceHub
// ═══════════════════════════════════════════════════════════════════

export const defaultServiceHub: ServiceHub = {
  messages: () => messagesService,
  threads: () => threadsService,
  models: () => modelsService,
  providers: () => providersService,
  dialog: () => dialogService,
  rag: () => ragService,
  mcp: () => mcpService,
  uploads: () => uploadsService,
  projects: () => projectsService,
  assistants: () => ({
    createAssistant: async (a) => {
      const list = loadFromStorage<Array<{ id?: string }>>('assistants', [])
      const item = a as { id?: string }
      const idx = list.findIndex((x) => x.id && x.id === item.id)
      if (idx >= 0) list[idx] = item
      else list.push(item)
      saveToStorage('assistants', list)
      return a
    },
    deleteAssistant: async (a) => {
      const item = a as { id?: string }
      const list = loadFromStorage<Array<{ id?: string }>>('assistants', [])
      saveToStorage(
        'assistants',
        list.filter((x) => x.id !== item?.id)
      )
    },
    getAssistants: async () => loadFromStorage<unknown[]>('assistants', []),
  }),
  path: () => ({
    sep: () => '/',
  }),
  events: () => eventsService,
  core: () => ({
    invoke: async <T>(cmd: string, _args?: Record<string, unknown>): Promise<T> => {
      throw new Error(`No backend for command '${cmd}' (web build)`)
    },
  }),
}
