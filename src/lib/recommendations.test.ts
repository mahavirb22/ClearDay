import { describe, expect, it } from 'vitest'
import { getAqiCategory } from './airQuality'
import { getRecommendations, type RoutinePreferences } from './recommendations'

const noPreferences: RoutinePreferences = {
  schoolRun: false,
  outdoorWork: false,
  sensitiveLungs: false,
  carFree: false,
}

describe('getAqiCategory', () => {
  it.each([
    [0, 'Good'],
    [50, 'Good'],
    [51, 'Moderate'],
    [100, 'Moderate'],
    [101, 'Unhealthy for sensitive groups'],
    [151, 'Unhealthy'],
    [201, 'Very unhealthy'],
    [301, 'Hazardous'],
  ])('classifies AQI %i', (aqi, label) => {
    expect(getAqiCategory(aqi).label).toBe(label)
  })
})

describe('getRecommendations', () => {
  it('suggests a time-bounded indoor alternative when air quality is unhealthy', () => {
    const recommendations = getRecommendations(151, noPreferences)

    expect(recommendations[0].id).toBe('indoor-workout')
    expect(recommendations[0].minutesOutdoorsShifted).toBe(30)
  })

  it('adapts a school-run suggestion to a car-free routine', () => {
    const recommendations = getRecommendations(72, {
      ...noPreferences,
      schoolRun: true,
      carFree: true,
    })

    expect(recommendations.find((item) => item.id === 'school-route')?.detail).toContain(
      'quieter side street',
    )
  })

  it('keeps the school-run suggestion practical for drivers too', () => {
    const schoolRun = getRecommendations(72, {
      ...noPreferences,
      schoolRun: true,
    }).find((item) => item.id === 'school-route')

    expect(schoolRun?.detail).toContain('engine running')
  })

  it('includes a practical indoor-air step on higher-pollution days', () => {
    const recommendations = getRecommendations(151, noPreferences)
    const indoorStep = recommendations.find((item) => item.id === 'fresh-air-window')

    expect(indoorStep?.detail).toContain('vented kitchen fan')
  })

  it('returns a small plan rather than an overwhelming list', () => {
    expect(getRecommendations(42, noPreferences)).toHaveLength(3)
  })
})
