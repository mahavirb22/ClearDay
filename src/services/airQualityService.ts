import type { AirQualitySnapshot, Location } from '../types/airQuality.js'

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

async function fetchJson(url: URL, signal?: AbortSignal): Promise<unknown> {
  const timeoutSignal = AbortSignal.timeout(10_000)
  const requestSignal = signal ? AbortSignal.any([signal, timeoutSignal]) : timeoutSignal
  const response = await fetch(url, { signal: requestSignal })
  if (!response.ok) {
    throw new Error(`Air-quality service returned ${response.status}. Please try again.`)
  }
  try {
    return await response.json()
  } catch {
    throw new Error('Air-quality service returned an invalid response. Please try again.')
  }
}

export async function searchCity(query: string, signal?: AbortSignal): Promise<Location> {
  const normalizedQuery = query.trim()
  if (normalizedQuery.length < 2 || normalizedQuery.length > 100) {
    throw new Error('Enter a city name between 2 and 100 characters.')
  }

  const url = new URL('https://geocoding-api.open-meteo.com/v1/search')
  url.searchParams.set('name', normalizedQuery)
  url.searchParams.set('count', '1')
  url.searchParams.set('language', 'en')
  url.searchParams.set('format', 'json')

  const result = await fetchJson(url, signal)
  const results = isRecord(result) && Array.isArray(result.results) ? result.results : []
  const match = results[0]
  if (!isRecord(match)) {
    throw new Error(`We couldn't find "${normalizedQuery}". Try another city or nearby town.`)
  }
  const name = match.name
  const latitude = match.latitude
  const longitude = match.longitude
  if (
    typeof name !== 'string' ||
    !name.trim() ||
    typeof latitude !== 'number' ||
    !Number.isFinite(latitude) ||
    latitude < -90 ||
    latitude > 90 ||
    typeof longitude !== 'number' ||
    !Number.isFinite(longitude) ||
    longitude < -180 ||
    longitude > 180
  ) {
    throw new Error('The location service returned invalid city coordinates. Try another city.')
  }

  return {
    name,
    region: [match.admin1, match.country]
      .filter((value): value is string => typeof value === 'string' && Boolean(value))
      .join(', '),
    latitude,
    longitude,
    isSample: false,
  }
}

export async function fetchAirQuality(
  location: Location,
  signal?: AbortSignal,
): Promise<AirQualitySnapshot> {
  if (
    !Number.isFinite(location.latitude) ||
    location.latitude < -90 ||
    location.latitude > 90 ||
    !Number.isFinite(location.longitude) ||
    location.longitude < -180 ||
    location.longitude > 180
  ) {
    throw new Error('Location coordinates are invalid. Search for a city or update your location.')
  }

  const url = new URL('https://air-quality-api.open-meteo.com/v1/air-quality')
  url.searchParams.set('latitude', String(location.latitude))
  url.searchParams.set('longitude', String(location.longitude))
  url.searchParams.set('current', 'us_aqi,pm2_5,pm10')
  url.searchParams.set('hourly', 'us_aqi')
  url.searchParams.set('forecast_days', '1')
  url.searchParams.set('timezone', 'auto')

  const result = await fetchJson(url, signal)
  const current = isRecord(result) && isRecord(result.current) ? result.current : null
  const currentAqi = current?.us_aqi
  const observedAt = current?.time

  if (
    typeof currentAqi !== 'number' ||
    !Number.isFinite(currentAqi) ||
    currentAqi < 0 ||
    currentAqi > 500 ||
    typeof observedAt !== 'string' ||
    !observedAt ||
    !Number.isFinite(Date.parse(observedAt))
  ) {
    throw new Error('The air-quality service did not return a current AQI reading.')
  }

  const hourlyData = isRecord(result) && isRecord(result.hourly) ? result.hourly : null
  const times: unknown[] = Array.isArray(hourlyData?.time) ? hourlyData.time : []
  const values: unknown[] = Array.isArray(hourlyData?.us_aqi) ? hourlyData.us_aqi : []
  const nextReading = times.findIndex(
    (time) => typeof time === 'string' && time >= observedAt,
  )
  const hourly =
    nextReading < 0
      ? []
      : times
          .slice(nextReading, nextReading + 8)
          .flatMap((time, index) => {
            const aqi = values[nextReading + index]
            return typeof time === 'string' &&
              typeof aqi === 'number' &&
              Number.isFinite(aqi) &&
              aqi >= 0 &&
              aqi <= 500
              ? [{ time, aqi }]
              : []
          })

  return {
    aqi: currentAqi,
    pm25:
      typeof current?.pm2_5 === 'number' &&
      Number.isFinite(current.pm2_5) &&
      current.pm2_5 >= 0
        ? current.pm2_5
        : null,
    pm10:
      typeof current?.pm10 === 'number' &&
      Number.isFinite(current.pm10) &&
      current.pm10 >= 0
        ? current.pm10
        : null,
    observedAt,
    hourly,
  }
}
