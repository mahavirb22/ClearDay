import type { IncomingMessage, ServerResponse } from 'node:http'
import {
  AssistantError,
  checkRateLimit,
  generateGeminiReply,
  parseChatRequest,
  type RateLimitMap,
} from '../src/server/assistant.js'

interface VercelJsonRequest extends IncomingMessage {
  body?: unknown
}

const rateLimits: RateLimitMap = new Map()
const maxRequestsPerMinute = 12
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

function getClientKey(request: VercelJsonRequest): string {
  const forwardedFor = request.headers['x-forwarded-for']
  const forwardedAddress = Array.isArray(forwardedFor) ? forwardedFor[0] : forwardedFor
  return forwardedAddress?.split(',')[0]?.trim() || request.socket.remoteAddress || 'unknown'
}

export async function assistantHandler(
  request: VercelJsonRequest,
  response: ServerResponse,
): Promise<void> {
  if (request.method !== 'POST') {
    response.setHeader('Allow', 'POST')
    sendJson(response, 405, { message: 'Use POST to ask the assistant.' })
    return
  }
  if (!request.headers['content-type']?.includes('application/json')) {
    sendJson(response, 415, { message: 'Send the question as JSON.' })
    return
  }
  if (!checkRateLimit(getClientKey(request), rateLimits, maxRequestsPerMinute)) {
    sendJson(response, 429, { message: 'Too many questions in a short time. Please wait a moment.' })
    return
  }

  let serializedBody: string
  try {
    serializedBody = JSON.stringify(request.body ?? null)
  } catch {
    sendJson(response, 400, { message: 'Send a valid JSON request.' })
    return
  }
  if (Buffer.byteLength(serializedBody) > maxBodyBytes) {
    sendJson(response, 413, { message: 'The request is too large.' })
    return
  }

  try {
    const { question, context } = parseChatRequest(request.body)
    const reply = await generateGeminiReply(question, context, {
      apiKey: process.env.GEMINI_API_KEY,
      model: process.env.GEMINI_MODEL,
    })
    sendJson(response, 200, { reply })
  } catch (error) {
    if (error instanceof AssistantError) {
      sendJson(response, error.status, { message: error.message })
      return
    }

    console.error(
      'ClearDay assistant request failed:',
      error instanceof Error ? error.message : 'Unknown server error',
    )
    sendJson(response, 500, { message: 'The assistant could not complete this request.' })
  }
}

export default assistantHandler
