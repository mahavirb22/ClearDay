import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from 'vitest'
import { createAppServer } from '../server'

type ProviderFetch = (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>

describe('ClearDay HTTP API', () => {
  let server: ReturnType<typeof createAppServer>
  let providerFetch: Mock<ProviderFetch>
  let baseUrl: string
  let temporaryDistRoot: string | undefined

  beforeEach(async () => {
    vi.stubEnv('GEMINI_API_KEY', '')
    vi.stubEnv('GEMINI_MODEL', 'gemini-test')
    providerFetch = vi.fn<ProviderFetch>(async () => Response.json({}))
    await startServer()
  })

  afterEach(async () => {
    await stopServer()
    if (temporaryDistRoot) {
      await rm(temporaryDistRoot, { recursive: true, force: true })
      temporaryDistRoot = undefined
    }
    vi.restoreAllMocks()
    vi.unstubAllEnvs()
  })

  async function stopServer() {
    if (!server?.listening) return
    await new Promise<void>((resolve, reject) => {
      server.close((error) => (error ? reject(error) : resolve()))
      server.closeAllConnections()
    })
  }

  async function startServer(options: { distRoot?: string; maxRequestsPerMinute?: number } = {}) {
    server = createAppServer({ fetcher: providerFetch, ...options })
    await new Promise<void>((resolve) => {
      server.listen(0, '127.0.0.1', resolve)
    })
    const address = server.address()
    if (!address || typeof address === 'string') throw new Error('Test server did not bind a port.')
    baseUrl = `http://127.0.0.1:${address.port}`
  }

  async function ask(
    payload: unknown,
    init: RequestInit = {},
  ): Promise<Response> {
    return fetch(`${baseUrl}/api/assistant`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      ...init,
    })
  }

  it('reports server readiness and rejects unsupported routes and methods', async () => {
    const health = await fetch(`${baseUrl}/api/health`)
    expect(health.status).toBe(200)
    await expect(health.json()).resolves.toEqual({ status: 'ok' })

    expect((await fetch(`${baseUrl}/api/assistant`)).status).toBe(405)
    expect((await fetch(`${baseUrl}/api/missing`)).status).toBe(404)
  })

  it('requires a JSON request and a non-empty, bounded question', async () => {
    const wrongType = await fetch(`${baseUrl}/api/assistant`, { method: 'POST' })
    expect(wrongType.status).toBe(415)

    const empty = await ask({ question: '   ' })
    expect(empty.status).toBe(400)

    const tooLong = await ask({ question: 'x'.repeat(501) })
    expect(tooLong.status).toBe(400)

    const nonObject = await ask(['not', 'an', 'object'])
    expect(nonObject.status).toBe(400)

    const noQuestion = await ask({ question: 42 })
    expect(noQuestion.status).toBe(400)

    const malformed = await fetch(`${baseUrl}/api/assistant`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{',
    })
    expect(malformed.status).toBe(400)

    const oversized = await fetch(`${baseUrl}/api/assistant`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ question: 'x'.repeat(9_000) }),
    })
    expect(oversized.status).toBe(413)
    expect(providerFetch).not.toHaveBeenCalled()
  })

  it('returns a clear configuration error without contacting Gemini when no key is set', async () => {
    const response = await ask({ question: 'How can I adjust my commute?' })

    expect(response.status).toBe(503)
    await expect(response.json()).resolves.toMatchObject({
      message: expect.stringContaining('GEMINI_API_KEY'),
    })
    expect(providerFetch).not.toHaveBeenCalled()
  })

  it('sends bounded context to Gemini and returns the generated text', async () => {
    vi.stubEnv('GEMINI_API_KEY', 'test-key')
    providerFetch.mockResolvedValue(
      Response.json({
        candidates: [{ content: { parts: [{ text: 'Try a quieter route.' }] } }],
      }),
    )

    const response = await ask({
      question: 'How can I adjust my commute?',
      context: {
        city: 'Bengaluru',
        aqi: 72,
        category: 'Moderate',
        pm25: 12.5,
        routines: ['carFree'],
      },
    })

    expect(response.status).toBe(200)
    await expect(response.json()).resolves.toEqual({ reply: 'Try a quieter route.' })
    expect(providerFetch).toHaveBeenCalledOnce()

    const [url, options] = providerFetch.mock.calls[0] as [URL, RequestInit]
    expect(String(url)).toBe(
      'https://generativelanguage.googleapis.com/v1beta/models/gemini-test:generateContent',
    )
    expect(new Headers(options.headers).get('x-goog-api-key')).toBe('test-key')
    const requestBody = JSON.parse(String(options.body)) as {
      contents: Array<{ parts: Array<{ text: string }> }>
      generationConfig: { maxOutputTokens: number }
    }
    expect(requestBody.generationConfig.maxOutputTokens).toBe(260)
    expect(requestBody.contents[0].parts[0].text).toContain('"city":"Bengaluru"')
  })

  it('sanitizes optional context and truncates oversized provider replies', async () => {
    vi.stubEnv('GEMINI_API_KEY', 'test-key')
    providerFetch.mockImplementation(async (_input, init) => {
      const requestBody = JSON.parse(String(init?.body)) as {
        contents: Array<{ parts: Array<{ text: string }> }>
      }
      const sentContext = JSON.parse(requestBody.contents[0].parts[0].text) as {
        context: { aqi: number | null; routines: string[]; city: string }
      }
      expect(sentContext.context.aqi).toBeNull()
      expect(sentContext.context.routines).toHaveLength(4)
      expect(sentContext.context.city).toHaveLength(80)
      return Response.json({
        candidates: [{ content: { parts: [{ text: 'a'.repeat(1_500) }] } }],
      })
    })

    const response = await ask({
      question: 'Help me plan.',
      context: {
        city: 'c'.repeat(120),
        aqi: Number.NaN,
        routines: ['1'.repeat(60), '2', '3', '4', '5'],
      },
    })
    const result = await response.json() as { reply: string }
    expect(response.status).toBe(200)
    expect(result.reply).toHaveLength(1_200)
  })

  it('handles provider errors, blocked prompts, and unreadable responses explicitly', async () => {
    vi.stubEnv('GEMINI_API_KEY', 'test-key')
    const logError = vi.spyOn(console, 'error').mockImplementation(() => undefined)

    providerFetch.mockResolvedValue(new Response('quota exceeded', { status: 429 }))
    expect((await ask({ question: 'How is the air?' })).status).toBe(502)

    providerFetch.mockResolvedValue(
      Response.json({ promptFeedback: { blockReason: 'SAFETY' } }),
    )
    const blocked = await ask({ question: 'How is the air?' })
    expect(blocked.status).toBe(502)
    await expect(blocked.json()).resolves.toMatchObject({
      message: expect.stringContaining('safety filter'),
    })

    providerFetch.mockResolvedValue(new Response('{', { status: 200 }))
    expect((await ask({ question: 'How is the air?' })).status).toBe(502)
    expect(logError).toHaveBeenCalled()
  })

  it('returns an explicit provider-network error', async () => {
    vi.stubEnv('GEMINI_API_KEY', 'test-key')
    vi.spyOn(console, 'error').mockImplementation(() => undefined)
    providerFetch.mockRejectedValue(new Error('provider is offline'))

    const response = await ask({ question: 'How is the air?' })
    expect(response.status).toBe(502)
    await expect(response.json()).resolves.toMatchObject({
      message: expect.stringContaining('could not reach'),
    })
  })

  it('limits requests per client over the configured interval', async () => {
    await stopServer()
    await startServer({ maxRequestsPerMinute: 2 })

    expect((await ask({ question: 'First question' })).status).toBe(503)
    expect((await ask({ question: 'Second question' })).status).toBe(503)
    expect((await ask({ question: 'Third question' })).status).toBe(429)
  })

  it('allows requests again after the rate-limit window expires', async () => {
    await stopServer()
    await startServer({ maxRequestsPerMinute: 1 })

    expect((await ask({ question: 'First question' })).status).toBe(503)
    const future = Date.now() + 61_000
    vi.spyOn(Date, 'now').mockReturnValue(future)
    expect((await ask({ question: 'After a minute' })).status).toBe(503)
  })

  it('serves built assets, client-side routes, and hardened static headers', async () => {
    temporaryDistRoot = await mkdtemp(join(tmpdir(), 'clearday-test-'))
    await writeFile(join(temporaryDistRoot, 'index.html'), '<main>test app</main>')
    await writeFile(join(temporaryDistRoot, 'app.js'), 'console.log("test")')
    await stopServer()
    await startServer({ distRoot: temporaryDistRoot })

    const page = await fetch(`${baseUrl}/`)
    expect(page.status).toBe(200)
    expect(page.headers.get('x-frame-options')).toBe('DENY')
    expect(await page.text()).toContain('test app')

    const clientRoute = await fetch(`${baseUrl}/today/plan`)
    expect(clientRoute.status).toBe(200)
    expect(await clientRoute.text()).toContain('test app')

    const script = await fetch(`${baseUrl}/app.js`)
    expect(script.headers.get('content-type')).toContain('text/javascript')

    expect((await fetch(`${baseUrl}/missing.js`)).status).toBe(404)
    expect((await fetch(`${baseUrl}/..%2fsecret.txt`)).status).toBe(403)
    expect((await fetch(`${baseUrl}/%ZZ`)).status).toBe(400)
    expect((await fetch(`${baseUrl}/`, { method: 'POST' })).status).toBe(405)
  })

  it('returns a clear not-found error when the production build is missing', async () => {
    temporaryDistRoot = await mkdtemp(join(tmpdir(), 'clearday-empty-'))
    await stopServer()
    await startServer({ distRoot: temporaryDistRoot })

    const response = await fetch(`${baseUrl}/`)
    expect(response.status).toBe(404)
    await expect(response.json()).resolves.toMatchObject({
      message: expect.stringContaining('Build the app'),
    })
  })
})
