export interface AssistantContext {
  city: string
  aqi: number | null
  category: string
  pm25: number | null
  routines: string[]
}

export interface ChatRequest {
  question: string
  context: AssistantContext
}
