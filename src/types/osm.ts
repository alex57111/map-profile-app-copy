export interface OsmFetchStatus {
  state: "idle" | "loading" | "ready" | "error"
  hasData: boolean
  source?: "cache" | "network"
  lastSuccessAt?: number
}

export type OsmFetchStatusListener = (status: OsmFetchStatus) => void
