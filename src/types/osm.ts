export interface OsmStageLoadStatus {
  firstStage: "idle" | "loading" | "ready" | "error"
  completedRadiusKm: number
}
