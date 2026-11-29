import type { ChatRequest } from '../types/assistant'

interface AssistantResponse {
  reply?: unknown
  message?: unknown
}

function isRecord(value: unknown): value is AssistantResponse {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

export async function askAssistant(request: ChatRequest): Promise<string> {
  const response = await fetch('/api/assistant', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(request),
  })

  let payload: AssistantResponse
  try {
    const result: unknown = await response.json()
    payload = isRecord(result) ? result : {}
  } catch {
    throw new Error('The assistant returned an unreadable response. Please try again.')
  }

  if (!response.ok) {
    throw new Error(
      typeof payload.message === 'string'
        ? payload.message
        : 'The assistant could not answer right now.',
    )
  }

  if (typeof payload.reply !== 'string' || !payload.reply.trim()) {
    throw new Error(
      typeof payload.message === 'string'
        ? payload.message
        : 'The assistant could not answer right now.',
    )
  }

  return payload.reply
}
