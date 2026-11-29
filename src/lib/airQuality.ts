import type { AqiCategory, Location } from '../types/airQuality'

export const SAMPLE_LOCATION: Location = {
  name: 'Delhi',
  region: 'India',
  latitude: 28.6139,
  longitude: 77.209,
  isSample: true,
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
