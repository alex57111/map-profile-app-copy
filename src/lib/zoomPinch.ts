// v2.47: состояние щипка-зума карты для индикатора «процент масштаба».
// Маленькое внешнее хранилище: LeafletMap публикует, ZoomPercentBadge подписывается —
// перерисовывается только значок, а не весь экран на каждый кадр жеста.
export interface PinchState { active: boolean; zoom: number }

let state: PinchState = { active: false, zoom: 0 }
const subs = new Set<() => void>()
let hideTimer: ReturnType<typeof setTimeout> | null = null
const HIDE_DELAY_MS = 400 // после отпускания пальцев значок ещё немного держится — без мигания

function set(next: PinchState) {
  if (next.active === state.active && next.zoom === state.zoom) return
  state = next
  subs.forEach((cb) => cb())
}

export const getPinchState = (): PinchState => state
export function subscribePinch(cb: () => void): () => void {
  subs.add(cb)
  return () => { subs.delete(cb) }
}

/** Щипок идёт (или обновился зум во время щипка). */
export function pinchUpdate(zoom: number): void {
  if (hideTimer) { clearTimeout(hideTimer); hideTimer = null }
  set({ active: true, zoom })
}

/** Щипок закончился — скрыть значок через небольшую паузу. */
export function pinchEnd(): void {
  if (hideTimer) clearTimeout(hideTimer)
  hideTimer = setTimeout(() => { hideTimer = null; set({ active: false, zoom: state.zoom }) }, HIDE_DELAY_MS)
}

/** Зум → процент по текущему диапазону карты: минимум = 0 %, максимум = 100 %, шаг 10 %. */
export function zoomToPercent(zoom: number, minZoom: number, maxZoom: number): number {
  if (maxZoom <= minZoom) return 0
  const raw = ((zoom - minZoom) / (maxZoom - minZoom)) * 100
  return Math.min(100, Math.max(0, Math.round(raw / 10) * 10))
}
