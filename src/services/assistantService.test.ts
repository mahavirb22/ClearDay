import { afterEach, describe, expect, it, vi } from 'vitest'
import { askAssistant } from './assistantService'

afterEach(() => {
  vi.unstubAllGlobals()
})

const request = {
  question: 'How should I change my commute?',
  context: {
    city: 'Delhi',
    aqi: 120,
    category: 'Unhealthy for sensitive groups',
    pm25: 24,
    routines: ['carFree'],
  },
}

describe('askAssistant', () => {
  it('posts the request and returns the assistant reply', async () => {
    const fetchMock = vi.fn(async () => Response.json({ reply: 'Try a quieter route.' }))
    vi.stubGlobal('fetch', fetchMock)

    await expect(askAssistant(request)).resolves.toBe('Try a quieter route.')
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/assistant',
      expect.objectContaining({
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(request),
      }),
    )
  })

  it('surfaces the API error message', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => Response.json({ message: 'Gemini is not configured.' }, { status: 503 })),
    )

    await expect(askAssistant(request)).rejects.toThrow('Gemini is not configured.')
  })

  it('rejects malformed or empty successful responses', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({ reply: ' ' })))

    await expect(askAssistant(request)).rejects.toThrow('could not answer')

    vi.stubGlobal('fetch', vi.fn(async () => new Response('not JSON', { status: 200 })))
    await expect(askAssistant(request)).rejects.toThrow('unreadable response')
  })
})
