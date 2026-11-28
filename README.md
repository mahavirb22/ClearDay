# ClearDay

ClearDay turns current outdoor air-quality readings into a short, practical plan for a household. It includes a city search, optional device location, hourly outlook, adaptable daily suggestions, a user-marked impact summary, and an optional AI Q&A.

## Run locally

Requires Node.js 20.19+ or 22.12+.

```powershell
npm install
npm run dev
```

Open the Vite URL printed in the terminal (usually `http://localhost:5173`). The app uses Open-Meteo's public geocoding and air-quality APIs; a network connection is needed for location and AQI data.

The AI chat is optional. To enable it, create a Gemini API key in [Google AI Studio](https://aistudio.google.com/apikey), copy `.env.example` to `.env`, add your key, and restart the app:

```powershell
Copy-Item .env.example .env
```

Set `GEMINI_API_KEY` in `.env`. Optionally change `GEMINI_MODEL` (defaults to `gemini-2.5-flash`). The key stays on the local server and is sent to Google's Gemini API from there; it is never included in browser code. Without a key, air-quality data and the deterministic daily plan still work; the chat clearly reports that Gemini has not been configured.

## Checks

```powershell
npm test
npm run lint
npm run build
```

To serve a production build locally, run `npm run build` followed by `npm start`.

## Data and safety

- Air readings use Open-Meteo's **US AQI** scale and are shown with their reported local observation time. Readings and forecasts are estimates, not personal exposure measurements.
- City search and selected coordinates are sent to Open-Meteo to retrieve location-specific results. ClearDay does not save them.
- If chat is enabled, the question and limited AQI/routine context are sent to the configured AI provider. ClearDay does not persist chats; review that provider's data policy before enabling it.
- Recommendations are general planning ideas, not diagnosis or medical advice. They avoid predicting individual health outcomes.
- The AI endpoint validates and bounds requests, applies a small in-memory per-client rate limit, and never logs question contents.
