import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import {
  ArrowDownRight,
  ArrowRight,
  Check,
  CheckCircle2,
  ChevronDown,
  CircleHelp,
  Clock3,
  CloudSun,
  Footprints,
  HeartPulse,
  House,
  LocateFixed,
  MapPin,
  MessageCircle,
  RefreshCw,
  Route,
  Search,
  Send,
  ShieldCheck,
  Sparkles,
  Sun,
  Wind,
} from 'lucide-react'
import {
  fetchAirQuality,
  formatLocalTime,
  getAqiCategory,
  SAMPLE_LOCATION,
  searchCity,
  type AirQualitySnapshot,
  type Location,
} from './lib/airQuality'
import {
  getRecommendations,
  type Recommendation,
  type RoutinePreferences,
} from './lib/recommendations'
import './App.css'

interface ChatMessage {
  role: 'user' | 'assistant'
  content: string
}

const preferenceOptions: Array<{
  id: keyof RoutinePreferences
  label: string
  icon: typeof HeartPulse
}> = [
  { id: 'schoolRun', label: 'School run', icon: Route },
  { id: 'outdoorWork', label: 'Outdoor work', icon: Sun },
  { id: 'sensitiveLungs', label: 'Sensitive lungs', icon: HeartPulse },
  { id: 'carFree', label: 'Car-free routine', icon: Footprints },
]

const recommendationIcons = {
  home: House,
  commute: Route,
  outside: Footprints,
}

function App() {
  const [location, setLocation] = useState<Location>(SAMPLE_LOCATION)
  const [airResult, setAirResult] = useState<{
    key: string
    snapshot?: AirQualitySnapshot
    error?: string
  } | null>(null)
  const [refreshKey, setRefreshKey] = useState(0)
  const [cityQuery, setCityQuery] = useState('')
  const [locationLoading, setLocationLoading] = useState(false)
  const [locationError, setLocationError] = useState('')
  const [preferences, setPreferences] = useState<RoutinePreferences>({
    schoolRun: false,
    outdoorWork: false,
    sensitiveLungs: false,
    carFree: false,
  })
  const [completedIds, setCompletedIds] = useState<string[]>([])
  const [messages, setMessages] = useState<ChatMessage[]>([])
  const [question, setQuestion] = useState('')
  const [chatLoading, setChatLoading] = useState(false)
  const [chatError, setChatError] = useState('')
  const searchController = useRef<AbortController | null>(null)
  const chatEndRef = useRef<HTMLDivElement>(null)
  const airRequestKey = `${location.latitude},${location.longitude}:${refreshKey}`
  const currentAirResult = airResult?.key === airRequestKey ? airResult : null
  const snapshot = currentAirResult?.snapshot ?? null
  const airLoading = currentAirResult === null
  const airError = currentAirResult?.error ?? ''

  useEffect(() => {
    const controller = new AbortController()
    fetchAirQuality(location, controller.signal)
      .then((result) => setAirResult({ key: airRequestKey, snapshot: result }))
      .catch((error: unknown) => {
        if (controller.signal.aborted) return
        setAirResult({
          key: airRequestKey,
          error:
            error instanceof Error
              ? error.message
              : 'Air-quality data is unavailable right now. Please try again.',
        })
      })

    return () => controller.abort()
  }, [airRequestKey, location])

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' })
  }, [messages, chatLoading])

  const category = snapshot ? getAqiCategory(snapshot.aqi) : null
  const recommendations = useMemo(
    () => (snapshot ? getRecommendations(snapshot.aqi, preferences) : []),
    [snapshot, preferences],
  )
  const minutesShifted = recommendations.reduce(
    (total, recommendation) =>
      completedIds.includes(recommendation.id)
        ? total + (recommendation.minutesOutdoorsShifted ?? 0)
        : total,
    0,
  )
  const completedCount = recommendations.filter((item) => completedIds.includes(item.id)).length
  const [today] = useState(() =>
    new Intl.DateTimeFormat('en', {
      weekday: 'long',
      month: 'long',
      day: 'numeric',
    }).format(new Date()),
  )

  async function handleCitySearch(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!cityQuery.trim()) return

    searchController.current?.abort()
    const controller = new AbortController()
    searchController.current = controller
    setLocationLoading(true)
    setLocationError('')

    try {
      const result = await searchCity(cityQuery, controller.signal)
      setLocation(result)
      setCityQuery('')
      setCompletedIds([])
    } catch (error) {
      if (!controller.signal.aborted) {
        setLocationError(
          error instanceof Error ? error.message : 'We could not find that place. Try again.',
        )
      }
    } finally {
      if (!controller.signal.aborted) setLocationLoading(false)
    }
  }

  function useDeviceLocation() {
    setLocationError('')
    if (!navigator.geolocation) {
      setLocationError('Location sharing is not available in this browser. Search for a city instead.')
      return
    }

    setLocationLoading(true)
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => {
        setLocation({
          name: 'Your area',
          region: 'Based on this device',
          latitude: coords.latitude,
          longitude: coords.longitude,
          isSample: false,
        })
        setCompletedIds([])
        setLocationLoading(false)
      },
      () => {
        setLocationError(
          'We could not access your location. Check your browser permission or search for a city.',
        )
        setLocationLoading(false)
      },
      { enableHighAccuracy: false, timeout: 10000, maximumAge: 300000 },
    )
  }

  function togglePreference(id: keyof RoutinePreferences) {
    setPreferences((current) => ({ ...current, [id]: !current[id] }))
  }

  function toggleRecommendation(recommendation: Recommendation) {
    setCompletedIds((current) =>
      current.includes(recommendation.id)
        ? current.filter((id) => id !== recommendation.id)
        : [...current, recommendation.id],
    )
  }

  async function handleAsk(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const trimmedQuestion = question.trim()
    if (!trimmedQuestion || chatLoading) return

    setQuestion('')
    setChatError('')
    setMessages((current) => [...current, { role: 'user', content: trimmedQuestion }])
    setChatLoading(true)

    try {
      const response = await fetch('/api/assistant', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          question: trimmedQuestion,
          context: {
            city: location.name,
            aqi: snapshot?.aqi ?? null,
            category: category?.label ?? 'Unavailable',
            pm25: snapshot?.pm25 ?? null,
            routines: Object.entries(preferences)
              .filter(([, selected]) => selected)
              .map(([name]) => name),
          },
        }),
      })
      let result: unknown
      try {
        result = await response.json()
      } catch {
        throw new Error('The assistant returned an unreadable response. Please try again.')
      }
      const payload =
        typeof result === 'object' && result !== null
          ? (result as { reply?: unknown; message?: unknown })
          : {}
      const reply = payload.reply
      if (typeof reply !== 'string' || !reply.trim()) {
        throw new Error(
          typeof payload.message === 'string'
            ? payload.message
            : 'The assistant could not answer right now.',
        )
      }
      if (!response.ok) {
        throw new Error(
          typeof payload.message === 'string'
            ? payload.message
            : 'The assistant could not answer right now.',
        )
      }
      setMessages((current) => [
        ...current,
        { role: 'assistant', content: reply },
      ])
    } catch (error) {
      setChatError(
        error instanceof Error
          ? error.message
          : 'The assistant is unavailable. Your daily plan is still ready to use.',
      )
    } finally {
      setChatLoading(false)
    }
  }

  return (
    <div className="app-shell">
      <header className="topbar">
        <a className="brand" href="#today" aria-label="ClearDay home">
          <span className="brand-mark" aria-hidden="true">
            <Wind size={19} strokeWidth={2.2} />
          </span>
          <span>clear<span className="brand-light">day</span></span>
        </a>
        <nav className="main-nav" aria-label="Main navigation">
          <a className="nav-link active" href="#today">Today</a>
          <a className="nav-link" href="#your-plan">Your plan</a>
          <a className="nav-link" href="#ask">Ask ClearDay</a>
        </nav>
        <a className="top-location" href="#location">
          <MapPin size={15} aria-hidden="true" />
          <span>{location.name}</span>
          <ChevronDown size={14} aria-hidden="true" />
        </a>
      </header>

      <main id="today" className="dashboard">
        <section className="welcome-row" aria-labelledby="page-title">
          <div className="welcome-copy">
            <div className="eyebrow"><span className="eyebrow-dot" /> YOUR DAILY AIR BRIEFING</div>
            <h1 id="page-title">A little more <span>breathing room.</span></h1>
            <p>A thoughtful, doable plan for the air outside — and the air at home.</p>
            <div className="date-line"><Sun size={15} aria-hidden="true" /> {today} <span>·</span> One day at a time</div>
          </div>

          <section id="location" className="location-box" aria-label="Choose a location">
            <div className="location-label"><MapPin size={14} aria-hidden="true" /> YOUR LOCATION</div>
            <div className="location-current">
              <span className="location-city">{location.name}</span>
              <span className="location-region">
                {location.region}{location.isSample ? ' · sample city' : ''}
              </span>
            </div>
            <form className="location-search" onSubmit={handleCitySearch}>
              <label className="sr-only" htmlFor="city-search">Search for a city</label>
              <Search size={16} aria-hidden="true" />
              <input
                id="city-search"
                value={cityQuery}
                onChange={(event) => setCityQuery(event.target.value)}
                placeholder="Search any city"
                autoComplete="off"
              />
              <button type="submit" disabled={locationLoading || !cityQuery.trim()} aria-label="Search city">
                {locationLoading ? <span className="mini-spinner" /> : <ArrowRight size={16} />}
              </button>
            </form>
            <button type="button" className="use-location" onClick={useDeviceLocation} disabled={locationLoading}>
              <LocateFixed size={14} aria-hidden="true" /> Use my location
            </button>
            {locationError && <p className="inline-error" role="alert">{locationError}</p>}
            <p className="privacy-note"><ShieldCheck size={13} aria-hidden="true" /> Used for Open-Meteo AQI lookup; not saved here.</p>
          </section>
        </section>

        <div className="section-rule"><span>THE OUTDOOR PICTURE</span><span className="rule-line" /></div>

        <section className="top-grid" aria-label="Current air quality and daily plan">
          <article className={`air-card ${category ? `tone-${category.tone}` : ''}`}>
            <div className="air-card-top">
              <div className="card-kicker"><span className="live-dot" /> CURRENT AIR QUALITY</div>
              <button
                className="icon-button air-refresh"
                type="button"
                onClick={() => setRefreshKey((key) => key + 1)}
                aria-label="Refresh air quality"
                disabled={airLoading}
              >
                <RefreshCw size={16} className={airLoading ? 'spin' : ''} />
              </button>
            </div>
            {airLoading ? (
              <div className="air-loading" role="status">Finding the latest reading…</div>
            ) : airError ? (
              <div className="air-error" role="alert">
                <CircleHelp size={22} />
                <p>{airError}</p>
                <button type="button" onClick={() => setRefreshKey((key) => key + 1)}>Try again</button>
              </div>
            ) : snapshot && category ? (
              <>
                <div className="air-main">
                  <div className="aqi-number-wrap">
                    <span className="aqi-number">{snapshot.aqi}</span>
                    <span className="aqi-scale">US AQI</span>
                  </div>
                  <div className="aqi-category">
                    <span className="aqi-category-label">{category.label}</span>
                    <p>{category.description}</p>
                  </div>
                </div>
                <div className="aqi-meter" aria-label={`AQI ${snapshot.aqi} out of 500`}>
                  <div className="aqi-meter-fill" style={{ width: `${Math.min(snapshot.aqi / 5, 100)}%` }} />
                </div>
                <div className="meter-labels"><span>0 · Good</span><span>100</span><span>200</span><span>300+</span></div>
                <div className="particle-readings" aria-label="Current particle readings">
                  <div><span>PM2.5</span><strong>{snapshot.pm25 === null ? '—' : snapshot.pm25.toFixed(1)}<small> µg/m³</small></strong></div>
                  <div><span>PM10</span><strong>{snapshot.pm10 === null ? '—' : snapshot.pm10.toFixed(1)}<small> µg/m³</small></strong></div>
                </div>
                <div className="air-card-bottom">
                  <span><Clock3 size={14} aria-hidden="true" /> Updated {formatLocalTime(snapshot.observedAt)} local time</span>
                  <span className="source-label">via Open-Meteo</span>
                </div>
              </>
            ) : null}
          </article>

          <article className="plan-card" id="your-plan">
            <div className="plan-heading">
              <div>
                <div className="card-kicker"><Sparkles size={14} aria-hidden="true" /> YOUR DAY, MADE EASIER</div>
                <h2>Today’s small wins</h2>
              </div>
              <span className="plan-count">{recommendations.length || '—'} steps</span>
            </div>
            <div className="plan-list">
              {airLoading ? (
                <div className="plan-placeholder" role="status">Putting your plan together…</div>
              ) : airError ? (
                <div className="plan-placeholder">Your personal plan will appear when a current air reading is available.</div>
              ) : recommendations.map((recommendation, index) => {
                const Icon = recommendationIcons[recommendation.kind]
                const isDone = completedIds.includes(recommendation.id)
                return (
                  <div className={`recommendation ${isDone ? 'is-complete' : ''}`} key={recommendation.id}>
                    <div className="recommendation-icon"><Icon size={17} aria-hidden="true" /></div>
                    <div className="recommendation-copy">
                      <div className="recommendation-title-row">
                        <span className="recommendation-index">0{index + 1}</span>
                        <h3>{recommendation.title}</h3>
                      </div>
                      <p>{recommendation.detail}</p>
                      <details className="why-detail">
                        <summary><CircleHelp size={12} aria-hidden="true" /> Why this?</summary>
                        <p>{recommendation.reason}</p>
                      </details>
                    </div>
                    <button
                      type="button"
                      className={`complete-button ${isDone ? 'done' : ''}`}
                      onClick={() => toggleRecommendation(recommendation)}
                      aria-label={`${isDone ? 'Undo' : 'Mark as done'}: ${recommendation.title}`}
                      aria-pressed={isDone}
                    >
                      {isDone ? <Check size={15} /> : <CheckCircle2 size={16} />}
                    </button>
                  </div>
                )
              })}
            </div>
            <div className="plan-footnote">
              <ShieldCheck size={14} aria-hidden="true" />
              <span>Helpful ideas, not medical advice. Make the choices that work for you.</span>
            </div>
          </article>
        </section>

        <div className="section-rule lower-rule"><span>MAKE IT YOURS</span><span className="rule-line" /></div>

        <section className="lower-grid" aria-label="Personalize and explore">
          <article className="trend-card">
            <div className="card-heading">
              <div>
                <div className="card-kicker">PLAN AROUND THE PEAKS</div>
                <h2>A glance at the day</h2>
              </div>
              <span className="small-chip"><span className="chip-dot" /> AQI by hour</span>
            </div>
            {airLoading ? (
              <div className="chart-placeholder" role="status">Loading hourly outlook…</div>
            ) : airError || !snapshot ? (
              <div className="chart-placeholder">Hourly outlook appears alongside a current reading.</div>
            ) : snapshot.hourly.length > 0 ? (
              <>
                <div
                  className="hourly-chart"
                  role="img"
                  aria-label={`Hourly air-quality forecast: ${snapshot.hourly.map((point) => `${formatLocalTime(point.time)}, AQI ${point.aqi}`).join('; ')}`}
                >
                  {snapshot.hourly.map((point, index) => {
                    const height = Math.max(12, Math.min(100, (point.aqi / 220) * 100))
                    return (
                      <div className="hour-bar-wrap" key={`${point.time}-${index}`}>
                        <span className="hour-value">{point.aqi}</span>
                        <div className="hour-bar-track">
                          <div
                            className={`hour-bar ${point.aqi > 100 ? 'bar-high' : point.aqi > 50 ? 'bar-mid' : ''}`}
                            style={{ height: `${height}%` }}
                          />
                        </div>
                        <span className="hour-label">{formatLocalTime(point.time).replace(':00', '')}</span>
                      </div>
                    )
                  })}
                </div>
                <p className="chart-caption"><ArrowDownRight size={14} aria-hidden="true" /> Use the quieter window for outdoor plans where possible.</p>
              </>
            ) : (
              <div className="chart-placeholder">No hourly outlook is available for this location right now.</div>
            )}
          </article>

          <article className="routine-card">
            <div className="card-heading">
              <div>
                <div className="card-kicker">BUILT AROUND YOUR DAY</div>
                <h2>What matters to you?</h2>
              </div>
              <span className="optional-label">OPTIONAL</span>
            </div>
            <p className="routine-intro">Pick what fits. Your suggestions will adapt — nothing is saved.</p>
            <div className="preference-list">
              {preferenceOptions.map(({ id, label, icon: Icon }) => (
                <button
                  key={id}
                  type="button"
                  className={`preference-option ${preferences[id] ? 'selected' : ''}`}
                  onClick={() => togglePreference(id)}
                  aria-pressed={preferences[id]}
                >
                  <span className="preference-icon"><Icon size={15} aria-hidden="true" /></span>
                  <span>{label}</span>
                  <span className="preference-check" aria-hidden="true">{preferences[id] && <Check size={13} />}</span>
                </button>
              ))}
            </div>
            <div className="routine-note"><HeartPulse size={15} aria-hidden="true" /><span>Recommendations are general guidance, not a diagnosis.</span></div>
          </article>
        </section>

        <section className="impact-banner" aria-live="polite">
          <div className="impact-icon"><Footprints size={20} aria-hidden="true" /></div>
          <div className="impact-copy">
            <span className="card-kicker">YOUR CHOICES, YOUR IMPACT</span>
            <h2>
              {minutesShifted > 0
                ? `${minutesShifted} minutes of outdoor time shifted indoors.`
                : completedCount > 0
                  ? `${completedCount} small ${completedCount === 1 ? 'step' : 'steps'} checked off today.`
                  : 'Small steps count — at your own pace.'}
            </h2>
            <p>
              {minutesShifted > 0
                ? 'Based on the activity you marked as done. This is time shifted, not a health-risk estimate.'
                : 'Mark a suggestion when you try it. We’ll reflect your choices here, without guessing at health outcomes.'}
            </p>
          </div>
          <div className="impact-stamp"><span>{String(completedCount).padStart(2, '0')}</span><small>STEPS<br />TODAY</small></div>
        </section>

        <section className="assistant-section" id="ask" aria-labelledby="assistant-title">
          <div className="assistant-intro">
            <span className="assistant-icon"><Sparkles size={18} aria-hidden="true" /></span>
            <div>
              <div className="card-kicker">A LITTLE MORE CLARITY</div>
              <h2 id="assistant-title">Ask ClearDay</h2>
              <p>Get a grounded explanation or a practical alternative for your day.</p>
            </div>
          </div>
          <div className="assistant-chat">
            <div className="chat-welcome">
              <div className="chat-avatar"><CloudSun size={17} aria-hidden="true" /></div>
              <div>
                <strong>Hi, I’m here to help you make sense of today.</strong>
                <p>Try “What should I change about my commute?” or “How can I freshen my room?”</p>
              </div>
            </div>
            {messages.map((message, index) => (
              <div className={`chat-message ${message.role}`} key={`${message.role}-${index}`}>
                {message.role === 'assistant' && <div className="chat-avatar"><Sparkles size={15} aria-hidden="true" /></div>}
                <p>{message.content}</p>
              </div>
            ))}
            {chatLoading && (
              <div className="chat-message assistant" role="status">
                <div className="chat-avatar"><Sparkles size={15} aria-hidden="true" /></div>
                <p className="typing-indicator"><span /><span /><span /> Checking your plan…</p>
              </div>
            )}
            {chatError && <p className="chat-error" role="alert">{chatError}</p>}
            <div ref={chatEndRef} />
            <form className="chat-form" onSubmit={handleAsk}>
              <label className="sr-only" htmlFor="assistant-question">Ask ClearDay a question</label>
              <MessageCircle size={17} aria-hidden="true" />
              <input
                id="assistant-question"
                value={question}
                onChange={(event) => setQuestion(event.target.value)}
                placeholder="Ask about your routine, commute, or indoor air…"
                maxLength={500}
                disabled={chatLoading}
              />
              <button type="submit" disabled={chatLoading || !question.trim()} aria-label="Send question">
                {chatLoading ? <span className="mini-spinner" /> : <Send size={16} />}
              </button>
            </form>
            <p className="chat-privacy"><ShieldCheck size={12} aria-hidden="true" /> If AI is enabled, your question goes to its provider. ClearDay doesn’t store chats.</p>
          </div>
        </section>

        <footer className="app-footer">
          <a className="brand footer-brand" href="#today"><span className="brand-mark"><Wind size={16} /></span><span>clearday</span></a>
          <span>Air data from Open-Meteo · US AQI scale</span>
          <a href="https://open-meteo.com/en/docs/air-quality-api" target="_blank" rel="noreferrer">About the data <ArrowRight size={13} /></a>
        </footer>
      </main>
    </div>
  )
}

export default App
