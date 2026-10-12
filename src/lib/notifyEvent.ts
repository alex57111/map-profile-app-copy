import { supabase } from './supabase'
import { Sentry } from './sentry'
import { reverseGeocodeFull } from './geocode'

// Заход 63: бот пишет в Telegram-группу о новых событиях (Edge Function notify-event).
// Всё «выстрелил и забыл»: сбой уведомления никогда не мешает созданию события или голосованию.
const ENABLED = import.meta.env.VITE_USE_SUPABASE === 'true'
const SYNC_MIN_INTERVAL_MS = 15_000
let lastSync = 0

async function call(body: Record<string, unknown>): Promise<void> {
  try {
    const { error } = await supabase.functions.invoke('notify-event', { body })
    if (error) throw error
  } catch (e) {
    Sentry.captureException(e, { tags: { op: 'notifyEvent', action: String(body.action) } })
  }
}

/** После создания события его автором: сообщение в группу (только 5 пользовательских типов — решает сервер). */
export function notifyEventCreated(eventId: string, lat: number, lng: number): void {
  if (!ENABLED) return
  // Адрес определяем на телефоне параллельно с созданием; сервер использует его, только если сам не справился.
  // Бот пишет только в тему области события; область не определилась (или вне 5 областей) — не зовём сервер.
  void reverseGeocodeFull(lat, lng).then(({ address, region }) => {
    if (region) return call({ action: 'post', eventId, ...(address ? { address } : {}), region })
  })
}

/** Убрать из группы сообщения о скрытых событиях. Не чаще раза в 15 с; вызов внутри окна не теряется, а откладывается. */
let syncTimer: ReturnType<typeof setTimeout> | null = null
export function syncEventPosts(): void {
  if (!ENABLED) return
  const now = Date.now()
  const wait = SYNC_MIN_INTERVAL_MS - (now - lastSync)
  if (wait > 0) {
    if (!syncTimer) syncTimer = setTimeout(() => { syncTimer = null; syncEventPosts() }, wait + 50)
    return
  }
  lastSync = now
  void call({ action: 'sync' })
}
