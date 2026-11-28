import type { ModelProvider } from '@/types'
import { providerMetadata } from '@/constants/providers'

interface ProviderBrandGlyphProps {
  providerName: string
  className?: string
}

function ProviderBrandGlyph({
  providerName,
  className = 'size-4',
}: ProviderBrandGlyphProps) {
  const key = providerName.toLowerCase()

  // OpenAI 6-petal swirl mark
  if (key.includes('openai') && !key.includes('azure')) {
    return (
      <svg viewBox="0 0 24 24" fill="currentColor" className={className} aria-hidden="true">
        <path d="M21.5 10.1a5.3 5.3 0 0 0-.45-4.36 5.38 5.38 0 0 0-5.8-2.58A5.3 5.3 0 0 0 11.27 1.5a5.38 5.38 0 0 0-5.13 3.73 5.3 5.3 0 0 0-3.55 2.57 5.38 5.38 0 0 0 .66 6.31 5.3 5.3 0 0 0 .45 4.35 5.38 5.38 0 0 0 5.8 2.59A5.3 5.3 0 0 0 13.48 22.5a5.38 5.38 0 0 0 5.13-3.73 5.3 5.3 0 0 0 3.55-2.57 5.38 5.38 0 0 0-.66-6.1ZM13.48 21a3.98 3.98 0 0 1-2.56-.93l.13-.07 4.24-2.45a.7.7 0 0 0 .35-.6v-5.98l1.79 1.03a.06.06 0 0 1 .03.05v4.94A4 4 0 0 1 13.48 21Zm-8.57-3.66a3.98 3.98 0 0 1-.48-2.68l.13.08 4.24 2.45a.7.7 0 0 0 .7 0l5.18-2.99v2.07a.06.06 0 0 1-.03.05l-4.29 2.48a4 4 0 0 1-5.45-1.46ZM3.79 8.48a3.98 3.98 0 0 1 2.08-1.75v5.05a.7.7 0 0 0 .35.6l5.18 2.99-1.79 1.03a.06.06 0 0 1-.06 0L5.26 13.9a4 4 0 0 1-1.47-5.42Zm14.74 3.43-5.18-2.99 1.79-1.03a.06.06 0 0 1 .06 0l4.29 2.48a4 4 0 0 1-.62 7.21v-5.07a.7.7 0 0 0-.34-.6Zm1.78-2.68-.13-.08-4.24-2.45a.7.7 0 0 0-.7 0l-5.18 2.99V7.62a.06.06 0 0 1 .03-.05l4.29-2.48a4 4 0 0 1 5.93 4.14Zm-11.21 3.7-1.79-1.03a.06.06 0 0 1-.03-.05V6.91a4 4 0 0 1 6.56-3.07l-.13.07-4.24 2.45a.7.7 0 0 0-.35.6l-.02 5.97Zm.97-2.1 2.31-1.33 2.31 1.33v2.66l-2.31 1.33-2.31-1.33V10.83Z" />
      </svg>
    )
  }

  // Azure geometric ribbon
  if (key.includes('azure')) {
    return (
      <svg viewBox="0 0 24 24" fill="currentColor" className={className} aria-hidden="true">
        <path d="M13.05 4.24 6.56 18.05a.9.9 0 0 1-.82.52H2.9a.7.7 0 0 1-.63-1L9.2 3.89a1.4 1.4 0 0 1 1.26-.79h1.96a.7.7 0 0 1 .63 1.14Zm.86 1.56-2.85 6.41a.7.7 0 0 0 .25.87l4.2 2.86-6.9 3.73a.7.7 0 0 0 .33 1.32h11.35a.9.9 0 0 0 .81-1.29L15.17 5.8a.7.7 0 0 0-1.26 0Z" />
      </svg>
    )
  }

  // Anthropic stylized A/\ mark
  if (key.includes('anthropic') || key.includes('claude')) {
    return (
      <svg viewBox="0 0 24 24" fill="currentColor" className={className} aria-hidden="true">
        <path d="M14.3 4.5h2.75l5.15 15h-2.8l-1.05-3.25h-4.7l-1.05 3.25h-2.75l4.45-15Zm.2 9.4h3.05l-1.52-4.8-1.53 4.8ZM7.1 4.5h2.7l5.05 15H12.1L7.1 4.5ZM2.15 19.5 6.5 6.75l1.45 4.2L5.05 19.5h-2.9Z" />
      </svg>
    )
  }

  // Google Gemini 4-point star sparkle
  if (key.includes('gemini') || key.includes('google')) {
    return (
      <svg viewBox="0 0 24 24" fill="currentColor" className={className} aria-hidden="true">
        <path d="M12 2c.6 5.2 4.8 9.4 10 10-5.2.6-9.4 4.8-10 10-.6-5.2-4.8-9.4-10-10 5.2-.6 9.4-4.8 10-10Z" />
      </svg>
    )
  }

  // OpenRouter routing nodes/fork
  if (key.includes('openrouter')) {
    return (
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true">
        <circle cx="5.5" cy="12" r="2.2" fill="currentColor" stroke="none" />
        <circle cx="18.5" cy="6.5" r="2.2" fill="currentColor" stroke="none" />
        <circle cx="18.5" cy="17.5" r="2.2" fill="currentColor" stroke="none" />
        <path d="M7.7 12h3.1c1.7 0 2.5-5.5 5.5-5.5M7.7 12h3.1c1.7 0 2.5 5.5 5.5 5.5" />
      </svg>
    )
  }

  // Mistral stepped mosaic M
  if (key.includes('mistral')) {
    return (
      <svg viewBox="0 0 24 24" fill="currentColor" className={className} aria-hidden="true">
        <path d="M3 4h4v3H3V4Zm14 0h4v3h-4V4ZM3 7.5h8v3H3v-3Zm10 0h8v3h-8v-3ZM3 11h18v3H3v-3Zm0 3.5h4V18H3v-3.5Zm7 0h4V18h-4v-3.5Zm7 0h4V18h-4v-3.5ZM2 18.5h6V21H2v-2.5Zm14 0h6V21h-6v-2.5Z" />
      </svg>
    )
  }

  // Groq high-speed bolt/orbit mark
  if (key.includes('groq')) {
    return (
      <svg viewBox="0 0 24 24" fill="currentColor" className={className} aria-hidden="true">
        <path d="M12 3a9 9 0 1 0 9 9h-3.2a5.8 5.8 0 1 1-1.7-4.1l2.25-2.25A8.96 8.96 0 0 0 12 3Zm0 5.5a3.5 3.5 0 1 0 3.5 3.5H12v2.7h6.3V12A6.3 6.3 0 0 0 12 5.7V8.5Z" />
      </svg>
    )
  }

  // xAI double slash X
  if (key.includes('xai') || key === 'x') {
    return (
      <svg viewBox="0 0 24 24" fill="currentColor" className={className} aria-hidden="true">
        <path d="M4.2 3.5h3.5l5.1 7.35L18.1 3.5h2.5l-6.45 8.85 6.85 8.15h-3.55l-5.35-7.65-5.6 7.65H4l6.75-9.15L4.2 3.5Z" />
      </svg>
    )
  }

  // MiniMax sonic wave concentric M
  if (key.includes('minimax')) {
    return (
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true">
        <path d="M4 16V9a2 2 0 0 1 3.5-1.3L12 13l4.5-5.3A2 2 0 0 1 20 9v7" />
        <path d="M8.5 16.5 12 12.5l3.5 4" />
      </svg>
    )
  }

  // Hugging Face smiling face mark
  if (key.includes('hugging') || key === 'hf') {
    return (
      <svg viewBox="0 0 24 24" fill="currentColor" className={className} aria-hidden="true">
        <path d="M12 2.5a9.5 9.5 0 1 0 9.5 9.5A9.51 9.51 0 0 0 12 2.5Zm-3.25 6.75a1.25 1.25 0 1 1-1.25 1.25 1.25 1.25 0 0 1 1.25-1.25Zm6.5 0a1.25 1.25 0 1 1-1.25 1.25 1.25 1.25 0 0 1 1.25-1.25ZM12 17.75c-2.6 0-4.7-1.55-5.15-3.65a.75.75 0 0 1 .93-.88c1.38.4 2.77.6 4.22.6s2.84-.2 4.22-.6a.75.75 0 0 1 .93.88c-.45 2.1-2.55 3.65-5.15 3.65Z" />
      </svg>
    )
  }

  // NVIDIA NIM optical spiral mark
  if (key.includes('nvidia')) {
    return (
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true">
        <path d="M3 12c2.5-4.5 6-6.5 10.5-6.5a7 7 0 0 1 0 14C8.5 19.5 5.2 16.5 3 12Z" />
        <path d="M8 12c1.4-2.2 3.3-3.2 5.5-3.2a3.7 3.7 0 0 1 0 7.4c-2.2 0-4-1.2-5.5-4.2Z" />
        <circle cx="13.5" cy="12" r="1.3" fill="currentColor" stroke="none" />
      </svg>
    )
  }

  // Ollama minimalist llama/cylinder head badge
  if (key.includes('ollama')) {
    return (
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true">
        <path d="M8.5 4.5 7 8.5v7.5a5 5 0 0 0 10 0V8.5l-1.5-4-2 2.5h-3L8.5 4.5Z" />
        <circle cx="10" cy="12.5" r="0.9" fill="currentColor" stroke="none" />
        <circle cx="14" cy="12.5" r="0.9" fill="currentColor" stroke="none" />
        <path d="M11 15.5c.6.5 1.4.5 2 0" />
      </svg>
    )
  }

  // llama.cpp local server engine chip
  if (key.includes('llama')) {
    return (
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true">
        <rect x="6" y="6" width="12" height="12" rx="2.5" />
        <rect x="9.5" y="9.5" width="5" height="5" rx="1" fill="currentColor" stroke="none" />
        <path d="M9 2.5V6M15 2.5V6M9 18v3.5M15 18v3.5M2.5 9H6M2.5 15H6M18 9h3.5M18 15h3.5" />
      </svg>
    )
  }

  // Generic cloud/API endpoint fallback
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true">
      <path d="M17.5 19H7a4.5 4.5 0 0 1-.4-8.98A5.5 5.5 0 0 1 17.3 8.5a4 4 0 0 1 .2 10.5Z" />
    </svg>
  )
}

export function ProvidersAvatar({
  provider,
  size = 'sm',
}: {
  provider: Pick<ModelProvider, 'provider'> | { provider: string }
  size?: 'sm' | 'md' | 'lg'
}) {
  const key = provider.provider
  const brandColor = providerMetadata[key]?.color || '#3b82f6'
  const isLightBrand = key === 'huggingface' || key === 'anthropic'

  const sizeClass =
    size === 'lg'
      ? 'w-10 h-10 rounded-xl'
      : size === 'md'
        ? 'w-9 h-9 rounded-xl'
        : 'size-6 rounded-full'

  const glyphClass =
    size === 'lg' ? 'size-5' : size === 'md' ? 'size-[18px]' : 'size-3.5'

  return (
    <div
      className={`${sizeClass} flex items-center justify-center shrink-0 shadow-sm`}
      style={{
        background: brandColor,
        color: isLightBrand ? '#18181b' : '#ffffff',
      }}
      title={providerMetadata[key]?.name || key}
    >
      <ProviderBrandGlyph providerName={key} className={glyphClass} />
    </div>
  )
}
