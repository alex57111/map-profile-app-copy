
import { useEffect, useRef, useState } from "react"
import type { Coords } from "../types/geo"
import { Sentry } from "../lib/sentry"
import { fetchOsmElements } from "../lib/osmFetch"

export interface OsmFetchStatus {
  state: "idle" | "loading" | "ready" | "error"
  hasData: boolean
  source?: "cache" | "network"
  lastSuccessAt?: number
}

type StatusListener = (status: OsmFetchStatus) => void

export interface OsmCamera {
  id: string
  lat: number
  lng: number
  type: "speed_camera" | "traffic_signals" | "average_speed"
  maxspeed?: number     // лимит скорости если указан в OSM
  direction?: number    // направление камеры если указано
  name?: string
}

// Кэш запросов: "lat_lng_zoom" → камеры
const cache = new Map<string, { cameras: OsmCamera[]; ts: number }>()
const CACHE_TTL_MS = 5 * 60_000  // 5 минут
const FETCH_RADIUS_M = 8000       // 8 км от центра карты

function cacheKey(lat: number, lng: number): string {
  // Округляем до ~1км для переиспользования кэша
  return `${(lat * 10).toFixed(0)}_${(lng * 10).toFixed(0)}`
}

async function fetchCamerasFromOsm(lat: number, lng: number, signal: AbortSignal): Promise<OsmCamera[]> {
  const query = `
    [out:json][timeout:10];
    (
      node["highway"="speed_camera"](around:${FETCH_RADIUS_M},${lat},${lng});
      node["enforcement"="maxspeed"](around:${FETCH_RADIUS_M},${lat},${lng});
      node["highway"="traffic_signals"]["camera"="yes"](around:${FETCH_RADIUS_M},${lat},${lng});
    );
    out body;
  `
  const url = `https://overpass-api.de/api/interpreter?data=${encodeURIComponent(query)}`
  const elements = await fetchOsmElements<any>(url, signal)
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  return elements.map((el: any): OsmCamera => {
    const tags = el.tags ?? {}
    let type: OsmCamera["type"] = "speed_camera"
    if (tags["highway"] === "traffic_signals") type = "speed_camera"
    if (tags["enforcement"] === "average_speed" || tags["camera:type"] === "average_speed") {
      type = "average_speed"
    }

    // Парсим лимит скорости
    let maxspeed: number | undefined
    const raw = tags["maxspeed"] ?? tags["maxspeed:enforcement"] ?? ""
    if (raw) {
      const n = parseInt(raw)
      if (!isNaN(n)) maxspeed = raw.includes("mph") ? Math.round(n * 1.60934) : n
    }

    // Направление камеры
    let direction: number | undefined
    const dir = tags["direction"] ?? tags["camera:direction"]
    if (dir !== undefined) {
      const d = parseFloat(dir)
      if (!isNaN(d)) direction = d
    }

    return {
      id: `osm-${el.id}`,
      lat: el.lat,
      lng: el.lon,
      type,
      maxspeed,
      direction,
      name: tags["name"] ?? tags["ref"],
    }
  })
}

export function useOsmCameras(mapCenter: Coords | null, onStatus?: StatusListener): OsmCamera[] {
  const [cameras, setCameras] = useState<OsmCamera[]>([])
  const onStatusRef = useRef(onStatus)
  const hasDataRef = useRef(false)
  const lastSuccessAtRef = useRef<number | undefined>(undefined)
  onStatusRef.current = onStatus
  const reportStatus = (state: OsmFetchStatus["state"], extra: Partial<OsmFetchStatus> = {}) => {
    onStatusRef.current?.({ state, hasData: hasDataRef.current, lastSuccessAt: lastSuccessAtRef.current, ...extra })
  }
  const requestRef = useRef<AbortController | null>(null)
  const requestIdRef = useRef(0)
  const latestKeyRef = useRef("")
  const lastKeyRef = useRef("")
  // Set during render so an old response cannot win before the new effect runs.
  const currentKey = mapCenter ? cacheKey(mapCenter.lat, mapCenter.lng) : ''
  latestKeyRef.current = currentKey

  useEffect(() => () => { requestRef.current?.abort() }, [])

  useEffect(() => {
    if (!mapCenter) {
      lastKeyRef.current = ""
      requestIdRef.current += 1
      requestRef.current?.abort()
      requestRef.current = null
      reportStatus("idle")
      return
    }

    const key = currentKey
    if (key === lastKeyRef.current) return
    lastKeyRef.current = key
    requestRef.current?.abort()
    const requestId = ++requestIdRef.current

    reportStatus("loading")

    // Проверяем кэш
    const cached = cache.get(key)
    if (cached && Date.now() - cached.ts < CACHE_TTL_MS) {
      setCameras(cached.cameras)
      hasDataRef.current = true
      lastSuccessAtRef.current = cached.ts
      reportStatus("ready", { source: "cache" })
      return
    }

    const controller = new AbortController()
    requestRef.current = controller
    let timedOut = false
    const timeoutId = setTimeout(() => { timedOut = true; controller.abort() }, 10000)

    fetchCamerasFromOsm(mapCenter.lat, mapCenter.lng, controller.signal)
      .then((result) => {
        if (controller.signal.aborted) return
        const successAt = Date.now()
        cache.set(key, { cameras: result, ts: successAt })
        if (requestId === requestIdRef.current && latestKeyRef.current === key) {
          setCameras(result)
          hasDataRef.current = true
          lastSuccessAtRef.current = successAt
          reportStatus("ready", { source: "network" })
        }
      })
      .catch((e) => {
        if (!timedOut && (controller.signal.aborted || (e instanceof Error && e.name === 'AbortError'))) return
        if (requestId === requestIdRef.current && latestKeyRef.current === key) {
          lastKeyRef.current = ""
          reportStatus("error")
        }
        // Не ломаем экран из-за отсутствия камер, но репортим — это может быть
        // признаком проблем с Overpass API, которые стоит увидеть в Sentry.
        Sentry.captureException(e, {
          tags: { op: 'useOsmCameras' },
          extra: { lat: mapCenter.lat, lng: mapCenter.lng, radiusM: FETCH_RADIUS_M },
        })
      })
      .finally(() => {
        clearTimeout(timeoutId)
        if (requestRef.current === controller) requestRef.current = null
      })

    return () => {
      if (latestKeyRef.current !== key) {
        clearTimeout(timeoutId)
        controller.abort()
      }
    }
  }, [mapCenter?.lat, mapCenter?.lng]) // eslint-disable-line react-hooks/exhaustive-deps

  return cameras
}
