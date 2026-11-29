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

export type AqiTone =
  | 'good'
  | 'moderate'
  | 'sensitive'
  | 'unhealthy'
  | 'very-unhealthy'
  | 'hazardous'

export interface AqiCategory {
  label: string
  shortLabel: string
  description: string
  tone: AqiTone
}
