export interface RoutinePreferences {
  schoolRun: boolean
  outdoorWork: boolean
  sensitiveLungs: boolean
  carFree: boolean
}

export type RecommendationKind = 'home' | 'commute' | 'outside'

export interface Recommendation {
  id: string
  kind: RecommendationKind
  title: string
  detail: string
  reason: string
  minutesOutdoorsShifted?: number
}

export function getRecommendations(
  aqi: number,
  preferences: RoutinePreferences,
): Recommendation[] {
  const recommendations: Recommendation[] = []

  if (aqi > 100) {
    recommendations.push({
      id: 'indoor-workout',
      kind: 'outside',
      title: 'Move one workout indoors',
      detail: 'If you planned a 30-minute outdoor workout, try an indoor version today.',
      reason: `The AQI is ${aqi}. Less time outdoors during a higher-reading period is a practical adjustment.`,
      minutesOutdoorsShifted: 30,
    })
  } else if (aqi > 50) {
    recommendations.push({
      id: 'easy-pace',
      kind: 'outside',
      title: 'Keep outdoor exercise easy',
      detail: 'Choose a gentler pace and take a break if the air feels uncomfortable.',
      reason: `The AQI is ${aqi}, so a lower-intensity plan is a sensible middle ground.`,
    })
  } else {
    recommendations.push({
      id: 'walk-errand',
      kind: 'outside',
      title: 'Make a short errand active',
      detail: 'If it works for you, walk or cycle for one nearby trip instead of driving.',
      reason: 'Today’s AQI is in the good range, making it a reasonable time for an outdoor alternative.',
    })
  }

  if (preferences.schoolRun) {
    recommendations.push({
      id: 'school-route',
      kind: 'commute',
      title: 'Make the school run a little calmer',
      detail: preferences.carFree
        ? 'Pick a quieter side street or leave a few minutes earlier to avoid the busiest stretch.'
        : 'Avoid waiting with the engine running; park a little away from the busiest pickup lane.',
      reason: 'Busy roads and idling vehicles add to the pollution around pickup points.',
    })
  } else if (preferences.outdoorWork) {
    recommendations.push({
      id: 'work-breaks',
      kind: 'commute',
      title: 'Plan short, shaded breaks',
      detail: 'When practical, group outdoor tasks and take breaks in a cleaner indoor space.',
      reason: 'Small schedule changes can reduce time spent in the busiest outdoor periods.',
    })
  } else if (preferences.carFree) {
    recommendations.push({
      id: 'transit-route',
      kind: 'commute',
      title: 'Choose a lower-traffic route',
      detail: 'Use a quieter street or a transit option that keeps you away from stop-and-go traffic.',
      reason: 'The route itself can make a daily trip feel more comfortable.',
    })
  } else {
    recommendations.push({
      id: 'commute',
      kind: 'commute',
      title: 'Try a lower-emission trip',
      detail: 'If it fits your route, use transit, share a ride, or combine a couple of errands into one trip.',
      reason: 'Fewer single-occupancy trips can reduce traffic emissions; choose an option that works for your day.',
    })
  }

  recommendations.push({
    id: 'fresh-air-window',
    kind: 'home',
    title: 'Give indoor air a little attention',
    detail:
      aqi > 100
        ? 'Close windows while outdoor AQI is higher than indoors; use a vented kitchen fan while cooking and run a purifier if you have one.'
        : 'Air out a room briefly when outdoor AQI is lower; use a vented kitchen fan and avoid indoor smoke when you can.',
    reason: preferences.sensitiveLungs
      ? 'A simple ventilation routine can help you make more intentional indoor-air choices.'
      : 'Indoor air matters too; choose a window of time that fits your space and routine.',
  })

  return recommendations.slice(0, 3)
}
