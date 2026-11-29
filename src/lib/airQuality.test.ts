import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  formatLocalTime,
  SAMPLE_LOCATION,
} from './airQuality'
import { fetchAirQuality, searchCity } from '../services/airQualityService'

afterEach(() => {
  vi.unstubAllGlobals()
})

function installFetchResponse(body: unknown, status = 200) {
  const fetchMock = vi.fn().mockResolvedValue(
    new Response(JSON.stringify(body), {
      status,
      headers: { 'Content-Type': 'application/json' },
    }),
  )
  vi.stubGlobal('fetch', fetchMock)
  return fetchMock
}

describe('searchCity', () => {
  it('trims a search and maps the first valid match', async () => {
    const fetchMock = installFetchResponse({
      results: [{
        name: 'Bengaluru',
        admin1: 'Karnataka',
        country: 'India',
        latitude: 12.9716,
        longitude: 77.5946,
      }],
    })

    await expect(searchCity('  Bengaluru  ')).resolves.toMatchObject({
      name: 'Bengaluru',
      region: 'Karnataka, India',
      latitude: 12.9716,
      longitude: 77.5946,
      isSample: false,
    })
    expect(String(fetchMock.mock.calls[0][0])).toContain('name=Bengaluru')
  })

  it.each(['', ' ', 'x', 'x'.repeat(101)])(
    'rejects invalid search length before making a request',
    async (query) => {
      const fetchMock = installFetchResponse({})

      await expect(searchCity(query)).rejects.toThrow('between 2 and 100 characters')
      expect(fetchMock).not.toHaveBeenCalled()
    },
  )

  it('reports an empty result', async () => {
    installFetchResponse({ results: [] })
    await expect(searchCity('Nowhere')).rejects.toThrow("We couldn't find")
  })

  it('rejects invalid coordinates from the geocoder', async () => {
    installFetchResponse({
      results: [{ name: 'Nowhere', latitude: 91, longitude: 0 }],
    })
    await expect(searchCity('Nowhere')).rejects.toThrow('invalid city coordinates')
  })

  it('surfaces provider HTTP errors', async () => {
    installFetchResponse({}, 503)
    await expect(searchCity('Bengaluru')).rejects.toThrow('returned 503')
  })

  it('reports malformed JSON responses clearly', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(new Response('{', { status: 200 })),
    )
    await expect(searchCity('Bengaluru')).rejects.toThrow('invalid response')
  })
})

describe('fetchAirQuality', () => {
  it('rejects invalid coordinates without making an API request', async () => {
    const fetchMock = installFetchResponse({})

    await expect(
      fetchAirQuality({ ...SAMPLE_LOCATION, latitude: 91 }),
    ).rejects.toThrow('coordinates are invalid')
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('maps current pollutants and returns the next eight hourly AQI readings', async () => {
    const times = Array.from({ length: 10 }, (_, index) => `2026-11-29T${String(index + 8).padStart(2, '0')}:00`)
    installFetchResponse({
      current: { time: times[2], us_aqi: 151, pm2_5: 31.7, pm10: 48.2 },
      hourly: { time: times, us_aqi: times.map((_, index) => index + 10) },
    })

    const snapshot = await fetchAirQuality(SAMPLE_LOCATION)
    expect(snapshot).toMatchObject({
      aqi: 151,
      pm25: 31.7,
      pm10: 48.2,
      observedAt: times[2],
    })
    expect(snapshot.hourly).toHaveLength(8)
    expect(snapshot.hourly[0]).toEqual({ time: times[2], aqi: 12 })
  })

  it('does not present past hourly readings as a forecast when current time is absent', async () => {
    installFetchResponse({
      current: { time: '2026-11-29T16:00', us_aqi: 42 },
      hourly: {
        time: ['2026-11-29T08:00', '2026-11-29T09:00'],
        us_aqi: [36, 39],
      },
    })

    await expect(fetchAirQuality(SAMPLE_LOCATION)).resolves.toMatchObject({ hourly: [] })
  })

  it('rejects missing or out-of-range AQI readings', async () => {
    installFetchResponse({ current: { time: '2026-11-29T10:00', us_aqi: 501 } })
    await expect(fetchAirQuality(SAMPLE_LOCATION)).rejects.toThrow('did not return a current AQI')

    installFetchResponse({ current: { time: 'invalid', us_aqi: 45 } })
    await expect(fetchAirQuality(SAMPLE_LOCATION)).rejects.toThrow('did not return a current AQI')
  })

  it('ignores malformed optional readings and hourly AQI values', async () => {
    installFetchResponse({
      current: { time: '2026-11-29T10:00', us_aqi: 45, pm2_5: -1 },
      hourly: {
        time: ['2026-11-29T10:00', '2026-11-29T11:00'],
        us_aqi: [45, 600],
      },
    })

    await expect(fetchAirQuality(SAMPLE_LOCATION)).resolves.toMatchObject({
      pm25: null,
      pm10: null,
      hourly: [{ time: '2026-11-29T10:00', aqi: 45 }],
    })
  })
})

describe('formatLocalTime', () => {
  it.each([
    ['2026-11-29T00:05', '12:05 AM'],
    ['2026-11-29T12:00', '12:00 PM'],
    ['2026-11-29T16:30', '4:30 PM'],
  ])('formats %s as %s', (value, expected) => {
    expect(formatLocalTime(value)).toBe(expected)
  })

  it('returns an unrecognized timestamp unchanged', () => {
    expect(formatLocalTime('unknown')).toBe('unknown')
  })
})
