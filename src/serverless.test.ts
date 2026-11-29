import type { IncomingMessage, ServerResponse } from 'node:http'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { assistantHandler } from '../api/assistant'
import healthHandler from '../api/health'

type JsonRequest = IncomingMessage & { body?: unknown }

let clientNumber = 0

function makeRequest(
  body: unknown,
  options: { method?: string; contentType?: string } = {},
): JsonRequest {
  clientNumber += 1
  return {
    method: options.method ?? 'POST',
    headers: {
      'content-type': options.contentType ?? 'application/json',
      'x-forwarded-for': `198.51.100.${clientNumber}`,
    },
    socket: { remoteAddress: '127.0.0.1' },
    body,
  } as unknown as JsonRequest
}

function makeResponse() {
  let statusCode = 200
  let responseText = ''
  const headers: Record<string, string | number | readonly string[]> = {}
  const response = {
    setHeader(name: string, value: string | number | readonly string[]) {
      headers[name] = value
      return this
    },
    writeHead(status: number, responseHeaders: Record<string, string>) {
      statusCode = status
      Object.assign(headers, responseHeaders)
      return this
    },
    end(body?: string | Uint8Array) {
      responseText = typeof body === 'string' ? body : ''
    },
  } as unknown as ServerResponse

  return {
    response,
    status: () => statusCode,
    headers,
    body: () => JSON.parse(responseText) as Record<string, unknown>,
  }
}

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
})

describe('Vercel assistant function', () => {
  it('rejects unsupported methods and non-JSON input', async () => {
    const wrongMethod = makeResponse()
    await assistantHandler(makeRequest({}, { method: 'GET' }), wrongMethod.response)
    expect(wrongMethod.status()).toBe(405)
    expect(wrongMethod.headers.Allow).toBe('POST')

    const wrongType = makeResponse()
    await assistantHandler(
      makeRequest({}, { contentType: 'text/plain' }),
      wrongType.response,
    )
    expect(wrongType.status()).toBe(415)
  })

  it('rejects oversized and invalid request bodies before calling Gemini', async () => {
    const fetchMock = vi.fn()
    vi.stubGlobal('fetch', fetchMock)

    const oversized = makeResponse()
    await assistantHandler(
      makeRequest({ question: 'x'.repeat(9_000) }),
      oversized.response,
    )
    expect(oversized.status()).toBe(413)

    const invalid = makeResponse()
    await assistantHandler(makeRequest({ question: '' }), invalid.response)
    expect(invalid.status()).toBe(400)
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('reports when the server-side Gemini key is not configured', async () => {
    vi.stubEnv('GEMINI_API_KEY', '')
    const response = makeResponse()

    await assistantHandler(
      makeRequest({ question: 'How is the air?' }),
      response.response,
    )

    expect(response.status()).toBe(503)
    expect(response.body().message).toContain('GEMINI_API_KEY')
  })

  it('uses the Gemini server key and returns a bounded answer', async () => {
    vi.stubEnv('GEMINI_API_KEY', 'vercel-test-key')
    vi.stubEnv('GEMINI_MODEL', 'gemini-test')
    const fetchMock = vi.fn().mockResolvedValue(
      Response.json({
        candidates: [{ content: { parts: [{ text: 'Choose a quieter route.' }] } }],
      }),
    )
    vi.stubGlobal('fetch', fetchMock)
    const response = makeResponse()

    await assistantHandler(
      makeRequest({
        question: 'How can I change my commute?',
        context: { city: 'Pune', aqi: 72, routines: ['carFree'] },
      }),
      response.response,
    )

    expect(response.status()).toBe(200)
    expect(response.body()).toEqual({ reply: 'Choose a quieter route.' })
    expect(new Headers(fetchMock.mock.calls[0][1].headers).get('x-goog-api-key')).toBe(
      'vercel-test-key',
    )
  })
})

describe('Vercel health function', () => {
  it('reports health and rejects unsupported methods', () => {
    const success = makeResponse()
    healthHandler({ method: 'GET' } as IncomingMessage, success.response)
    expect(success.status()).toBe(200)
    expect(success.body()).toEqual({ status: 'ok' })

    const unsupported = makeResponse()
    healthHandler({ method: 'POST' } as IncomingMessage, unsupported.response)
    expect(unsupported.status()).toBe(405)
  })
})
