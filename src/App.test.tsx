// @vitest-environment jsdom

import { cleanup, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import '@testing-library/jest-dom/vitest'
import App from './App'

const currentAirQuality = {
  current: {
    time: '2026-11-29T10:00',
    us_aqi: 52,
    pm2_5: 12.5,
    pm10: 21.3,
  },
  hourly: {
    time: Array.from({ length: 10 }, (_, index) => `2026-11-29T${String(index + 10).padStart(2, '0')}:00`),
    us_aqi: [52, 53, 54, 55, 56, 57, 58, 59, 60, 61],
  },
}

function installAppFetch(options: {
  failAirQuality?: boolean
  assistantStatus?: number
  malformedAssistant?: boolean
} = {}) {
  const fetchMock = vi.fn(
    async (input: RequestInfo | URL, _init?: RequestInit): Promise<Response> => {
      const url = String(input)
      if (url.includes('/v1/search')) {
        return Response.json({
          results: [{
            name: 'Bengaluru',
            admin1: 'Karnataka',
            country: 'India',
            latitude: 12.9716,
            longitude: 77.5946,
          }],
        })
      }
      if (url.includes('/v1/air-quality')) {
        if (options.failAirQuality) throw new Error('Network unavailable')
        return Response.json(currentAirQuality)
      }
      if (url === '/api/assistant') {
        if (options.malformedAssistant) return new Response('not JSON', { status: 200 })
        return options.assistantStatus && options.assistantStatus >= 400
          ? Response.json({ message: 'Gemini is not configured.' }, { status: options.assistantStatus })
          : Response.json({ reply: 'Try a quieter route and avoid the busiest road.' })
      }
      return Response.json({ message: 'Unexpected test request.' }, { status: 404 })
    },
  )

  vi.stubGlobal('fetch', fetchMock)
  return fetchMock
}

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

beforeEach(() => {
  Object.defineProperty(Element.prototype, 'scrollIntoView', {
    configurable: true,
    value: vi.fn(),
  })
})

describe('ClearDay dashboard', () => {
  it('renders the live snapshot and adapts recommendations to household preferences', async () => {
    const fetchMock = installAppFetch()
    const user = userEvent.setup()
    render(<App />)

    expect(await screen.findByText('Moderate')).toBeVisible()
    expect(screen.getByText('12.5')).toBeVisible()
    const airRequestCount = fetchMock.mock.calls.filter(([input]) =>
      String(input).includes('/v1/air-quality'),
    ).length

    const sensitiveLungs = screen.getByRole('button', { name: 'Sensitive lungs' })
    await user.click(sensitiveLungs)
    expect(sensitiveLungs).toHaveAttribute('aria-pressed', 'true')

    const indoorStep = screen.getByRole('button', {
      name: 'Mark as done: Give indoor air a little attention',
    })
    const whyButtons = screen.getAllByText('Why this?', { selector: 'summary' })
    await user.click(whyButtons[2])
    expect(screen.getByText(/intentional indoor-air choices/i)).toBeVisible()
    expect(indoorStep).toBeEnabled()
    expect(
      fetchMock.mock.calls.filter(([input]) => String(input).includes('/v1/air-quality')),
    ).toHaveLength(airRequestCount)
  })

  it('updates the impact summary when a recommendation is checked off', async () => {
    installAppFetch()
    const user = userEvent.setup()
    render(<App />)

    const completeButton = await screen.findByRole('button', {
      name: 'Mark as done: Keep outdoor exercise easy',
    })
    await user.click(completeButton)

    expect(
      screen.getByRole('heading', { name: '1 small step checked off today.' }),
    ).toBeVisible()
    expect(completeButton).toHaveAttribute('aria-pressed', 'true')
  })

  it('searches for a city and reloads the AQI for the selected coordinates', async () => {
    const fetchMock = installAppFetch()
    const user = userEvent.setup()
    render(<App />)

    const location = screen.getByRole('region', { name: 'Choose a location' })
    await user.type(within(location).getByRole('textbox', { name: 'Search for a city' }), 'Bengaluru')
    await user.click(within(location).getByRole('button', { name: 'Search city' }))

    expect(await within(location).findByText('Bengaluru')).toBeVisible()
    expect(await screen.findByText('Moderate')).toBeVisible()
    expect(fetchMock.mock.calls.some(([input]) => String(input).includes('latitude=12.9716'))).toBe(true)
  })

  it('explains an unsuccessful city search without replacing the current location', async () => {
    const fetchMock = installAppFetch()
    fetchMock.mockImplementation(async (input) => {
      if (String(input).includes('/v1/search')) return Response.json({ results: [] })
      if (String(input).includes('/v1/air-quality')) return Response.json(currentAirQuality)
      return Response.json({ message: 'Unexpected request.' }, { status: 404 })
    })
    const user = userEvent.setup()
    render(<App />)

    const location = screen.getByRole('region', { name: 'Choose a location' })
    await user.type(within(location).getByRole('textbox', { name: 'Search for a city' }), 'Atlantis')
    await user.click(within(location).getByRole('button', { name: 'Search city' }))

    expect(await screen.findByRole('alert')).toHaveTextContent("We couldn't find")
    expect(within(location).getByText('Delhi')).toBeVisible()
  })

  it('uses browser location only after the user requests it', async () => {
    installAppFetch()
    const getCurrentPosition = vi.fn((success: PositionCallback) => {
      success({
        coords: {
          latitude: 47.6062,
          longitude: -122.3321,
          accuracy: 10,
          altitude: null,
          altitudeAccuracy: null,
          heading: null,
          speed: null,
        },
        timestamp: Date.now(),
      })
    })
    Object.defineProperty(navigator, 'geolocation', {
      configurable: true,
      value: { getCurrentPosition },
    })
    const user = userEvent.setup()
    render(<App />)

    await user.click(screen.getByRole('button', { name: 'Use my location' }))
    expect(await screen.findByRole('link', { name: 'Your area' })).toBeVisible()
    expect(getCurrentPosition).toHaveBeenCalledOnce()
  })

  it('explains when browser location permission is denied', async () => {
    installAppFetch()
    const getCurrentPosition = vi.fn((_success: PositionCallback, error: PositionErrorCallback) => {
      error({
        code: 1,
        message: 'permission denied',
        PERMISSION_DENIED: 1,
        POSITION_UNAVAILABLE: 2,
        TIMEOUT: 3,
      })
    })
    Object.defineProperty(navigator, 'geolocation', {
      configurable: true,
      value: { getCurrentPosition },
    })
    const user = userEvent.setup()
    render(<App />)

    await user.click(screen.getByRole('button', { name: 'Use my location' }))
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Check your browser permission or search for a city',
    )
  })

  it('shows Gemini answers and gracefully surfaces an unconfigured service', async () => {
    installAppFetch()
    const user = userEvent.setup()
    render(<App />)

    const askInput = screen.getByRole('textbox', { name: 'Ask ClearDay a question' })
    await user.type(askInput, 'How should I change my commute?')
    await user.click(screen.getByRole('button', { name: 'Send question' }))
    expect(await screen.findByText('Try a quieter route and avoid the busiest road.')).toBeVisible()

    cleanup()
    installAppFetch({ assistantStatus: 503 })
    render(<App />)
    await screen.findByText('Moderate')
    await user.type(screen.getByRole('textbox', { name: 'Ask ClearDay a question' }), 'Can you help?')
    await user.click(screen.getByRole('button', { name: 'Send question' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Gemini is not configured.')
  })

  it('shows a clear error if the assistant response is malformed', async () => {
    installAppFetch({ malformedAssistant: true })
    const user = userEvent.setup()
    render(<App />)

    await user.type(screen.getByRole('textbox', { name: 'Ask ClearDay a question' }), 'Help me plan.')
    await user.click(screen.getByRole('button', { name: 'Send question' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('unreadable response')
  })

  it('shows a clear data error and allows retrying', async () => {
    const fetchMock = installAppFetch({ failAirQuality: true })
    const user = userEvent.setup()
    render(<App />)

    expect(await screen.findByRole('alert')).toHaveTextContent('Network unavailable')
    const retry = screen.getByRole('button', { name: 'Try again' })
    fetchMock.mockImplementationOnce(async (input) => {
      if (String(input).includes('/v1/air-quality')) return Response.json(currentAirQuality)
      throw new Error('Unexpected request during retry.')
    })
    await user.click(retry)
    expect(await screen.findByText('Moderate')).toBeVisible()
  })
})
