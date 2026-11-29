import 'dotenv/config'
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import { readFile } from 'node:fs/promises'
import { extname, join, resolve, sep } from 'node:path'
import { pathToFileURL } from 'node:url'
import {
  AssistantError,
  checkRateLimit,
  generateGeminiReply,
  parseChatRequest,
  type RateLimitMap,
} from './src/server/assistant.js'

class HttpError extends Error {
  status: number

  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}

const defaultDistRoot = resolve(process.cwd(), 'dist')
const defaultMaxRequestsPerMinute = 12
const maxBodyBytes = 8_192

function sendJson(
  response: ServerResponse,
  status: number,
  payload: Record<string, unknown>,
) {
  response.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
  })
  response.end(JSON.stringify(payload))
}

async function readJsonBody(request: IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = []
  let bytes = 0

  for await (const chunk of request) {
    const data = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)
    bytes += data.length
    if (bytes > maxBodyBytes) {
      throw new HttpError(413, 'The request is too large.')
    }
    chunks.push(data)
  }

  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8')) as unknown
  } catch {
    throw new HttpError(400, 'Send a valid JSON request.')
  }
}

const contentTypes: Record<string, string> = {
  '.css': 'text/css; charset=utf-8',
  '.html': 'text/html; charset=utf-8',
  '.ico': 'image/x-icon',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.woff2': 'font/woff2',
}

async function serveStatic(pathname: string, response: ServerResponse, distRoot: string) {
  let decodedPath: string
  try {
    decodedPath = decodeURIComponent(pathname)
  } catch {
    sendJson(response, 400, { message: 'The requested path is invalid.' })
    return
  }

  const candidate = resolve(distRoot, decodedPath === '/' ? 'index.html' : `.${decodedPath}`)
  if (candidate !== distRoot && !candidate.startsWith(`${distRoot}${sep}`)) {
    sendJson(response, 403, { message: 'That path is not available.' })
    return
  }

  let filePath = candidate
  let contents: Buffer
  try {
    contents = await readFile(filePath)
  } catch (error) {
    const missingFile =
      typeof error === 'object' && error !== null && 'code' in error && error.code === 'ENOENT'
    if (!missingFile || extname(decodedPath)) {
      sendJson(response, missingFile ? 404 : 500, { message: 'The requested page was not found.' })
      return
    }
    filePath = join(distRoot, 'index.html')
    try {
      contents = await readFile(filePath)
    } catch {
      sendJson(response, 404, { message: 'Build the app before starting the production server.' })
      return
    }
  }

  response.writeHead(200, {
    'Content-Type': contentTypes[extname(filePath)] ?? 'application/octet-stream',
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
    'Referrer-Policy': 'strict-origin-when-cross-origin',
  })
  response.end(contents)
}

export interface AppServerOptions {
  distRoot?: string
  maxRequestsPerMinute?: number
  fetcher?: typeof fetch
}

export function createAppServer(options: AppServerOptions = {}) {
  const distRoot = options.distRoot ?? defaultDistRoot
  const maxRequestsPerMinute = options.maxRequestsPerMinute ?? defaultMaxRequestsPerMinute
  const fetcher = options.fetcher ?? fetch
  const rateLimits: RateLimitMap = new Map()
  const server = createServer(async (request, response) => {
    const url = new URL(request.url ?? '/', 'http://localhost')

    if (url.pathname === '/api/health' && request.method === 'GET') {
      sendJson(response, 200, { status: 'ok' })
      return
    }

    if (url.pathname === '/api/assistant') {
      if (request.method !== 'POST') {
        sendJson(response, 405, { message: 'Use POST to ask the assistant.' })
        return
      }
      if (!request.headers['content-type']?.includes('application/json')) {
        sendJson(response, 415, { message: 'Send the question as JSON.' })
        return
      }
      if (!checkRateLimit(
        request.socket.remoteAddress ?? 'unknown',
        rateLimits,
        maxRequestsPerMinute,
      )) {
        sendJson(response, 429, { message: 'Too many questions in a short time. Please wait a moment.' })
        return
      }

      try {
        const { question, context } = parseChatRequest(await readJsonBody(request))
        const reply = await generateGeminiReply(question, context, {
          apiKey: process.env.GEMINI_API_KEY,
          model: process.env.GEMINI_MODEL,
          fetcher,
        })
        sendJson(response, 200, { reply })
      } catch (error) {
        if (error instanceof HttpError || error instanceof AssistantError) {
          sendJson(response, error.status, { message: error.message })
          return
        }
        console.error(
          'ClearDay assistant request failed:',
          error instanceof Error ? error.message : 'Unknown server error',
        )
        sendJson(response, 500, { message: 'The assistant could not complete this request.' })
      }
      return
    }

    if (url.pathname.startsWith('/api/')) {
      sendJson(response, 404, { message: 'That API route does not exist.' })
      return
    }

    if (request.method !== 'GET') {
      sendJson(response, 405, { message: 'This method is not supported.' })
      return
    }

    await serveStatic(url.pathname, response, distRoot)
  })

  server.headersTimeout = 10_000
  server.requestTimeout = 20_000
  return server
}

const isEntrypoint =
  process.argv[1] !== undefined &&
  import.meta.url === pathToFileURL(resolve(process.argv[1])).href

if (isEntrypoint) {
  const port = Number(process.env.PORT ?? 8787)
  createAppServer().listen(port, () => {
    console.info(`ClearDay API listening on http://localhost:${port}`)
  })
}
