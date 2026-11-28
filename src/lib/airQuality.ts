export interface Location {
  name: string
  region: string
  latitude: number
  longitude: number
  isSample: boolean
}

export interface HourlyReading {
  time: string
  aqi: number
}

export interface AirQualitySnapshot {
  aqi: number
  pm25: number | null
  pm10: number | null
  observedAt: string
  hourly: HourlyReading[]
}

interface GeocodingResponse {
  results?: Array<{
    name: string
    admin1?: string
    country?: string
    latitude: number
    longitude: number
  }>
}

interface AirQualityResponse {
  current?: {
    time?: string
    us_aqi?: number
    pm2_5?: number
    pm10?: number
  }
  hourly?: {
    time?: string[]
    us_aqi?: Array<number | null>
  }
}

export const SAMPLE_LOCATION: Location = {
  name: 'Delhi',
  region: 'India',
  latitude: 28.6139,
  longitude: 77.209,
  isSample: true,
}

async function fetchJson<T>(url: URL, signal?: AbortSignal): Promise<T> {
  const response = await fetch(url, { signal })
  if (!response.ok) {
    throw new Error(`Air-quality service returned ${response.status}. Please try again.`)
  }
  return (await response.json()) as T
}

export async function searchCity(query: string, signal?: AbortSignal): Promise<Location> {
  const url = new URL('https://geocoding-api.open-meteo.com/v1/search')
  url.searchParams.set('name', query.trim())
  url.searchParams.set('count', '1')
  url.searchParams.set('language', 'en')
  url.searchParams.set('format', 'json')

  const result = await fetchJson<GeocodingResponse>(url, signal)
  const match = result.results?.[0]
  if (!match) {
    throw new Error(`We couldn't find "${query.trim()}". Try another city or nearby town.`)
  }

  return {
    name: match.name,
    region: [match.admin1, match.country].filter(Boolean).join(', '),
    latitude: match.latitude,
    longitude: match.longitude,
    isSample: false,
  }
}

export async function fetchAirQuality(
  location: Location,
  signal?: AbortSignal,
): Promise<AirQualitySnapshot> {
  const url = new URL('https://air-quality-api.open-meteo.com/v1/air-quality')
  url.searchParams.set('latitude', String(location.latitude))
  url.searchParams.set('longitude', String(location.longitude))
  url.searchParams.set('current', 'us_aqi,pm2_5,pm10')
  url.searchParams.set('hourly', 'us_aqi')
  url.searchParams.set('forecast_days', '1')
  url.searchParams.set('timezone', 'auto')

  const result = await fetchJson<AirQualityResponse>(url, signal)
  const current = result.current
  const currentAqi = current?.us_aqi
  const observedAt = current?.time

  if (typeof currentAqi !== 'number' || !observedAt) {
    throw new Error('The air-quality service did not return a current AQI reading.')
  }

  const times = result.hourly?.time ?? []
  const values = result.hourly?.us_aqi ?? []
  const nextReading = Math.max(
    0,
    times.findIndex((time) => time >= observedAt),
  )
  const hourly = times
    .slice(nextReading, nextReading + 8)
    .map((time, index) => ({ time, aqi: values[nextReading + index] }))
    .filter((reading): reading is HourlyReading => typeof reading.aqi === 'number')

  return {
    aqi: currentAqi,
    pm25: typeof current.pm2_5 === 'number' ? current.pm2_5 : null,
    pm10: typeof current.pm10 === 'number' ? current.pm10 : null,
    observedAt,
    hourly,
  }
}

export interface AqiCategory {
  label: string
  shortLabel: string
  description: string
  tone: 'good' | 'moderate' | 'sensitive' | 'unhealthy' | 'very-unhealthy' | 'hazardous'
}

export function getAqiCategory(aqi: number): AqiCategory {
  if (aqi <= 50) {
    return {
      label: 'Good',
      shortLabel: 'Good air',
      description: 'Air quality is satisfactory. It’s a good day for your usual outdoor plans.',
      tone: 'good',
    }
  }
  if (aqi <= 100) {
    return {
      label: 'Moderate',
      shortLabel: 'Fair air',
      description: 'Most people can enjoy their day. If you’re sensitive, take it a little easier outdoors.',
      tone: 'moderate',
    }
  }
  if (aqi <= 150) {
    return {
      label: 'Unhealthy for sensitive groups',
      shortLabel: 'Take extra care',
      description: 'Sensitive groups may feel effects. Consider shortening or moving intense outdoor activity.',
      tone: 'sensitive',
    }
  }
  if (aqi <= 200) {
    return {
      label: 'Unhealthy',
      shortLabel: 'Limit time outside',
      description: 'Reduce prolonged or intense outdoor activity. Bring exercise indoors if you can.',
      tone: 'unhealthy',
    }
  }
  if (aqi <= 300) {
    return {
      label: 'Very unhealthy',
      shortLabel: 'Stay mindful indoors',
      description: 'Everyone may be affected. Keep outdoor time brief and prioritize cleaner indoor air.',
      tone: 'very-unhealthy',
    }
  }
  return {
    label: 'Hazardous',
    shortLabel: 'Hazardous air',
    description: 'Avoid outdoor exertion and follow local public-health guidance.',
    tone: 'hazardous',
  }
}

export function formatLocalTime(value: string): string {
  const time = value.match(/T(\d{2}):(\d{2})/)
  if (!time) return value

  const hour = Number(time[1])
  const minute = Number(time[2])
  const period = hour >= 12 ? 'PM' : 'AM'
  return `${hour % 12 || 12}:${String(minute).padStart(2, '0')} ${period}`
}
