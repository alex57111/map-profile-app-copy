// Заход 63: бот пишет в Telegram-группу о новых событиях и убирает сообщение, когда событие скрыто.
// Вызывается из приложения (не DB-триггером):
//   {action:'post', eventId}  — после создания события его автором: адрес (Nominatim, с кэшем) → сообщение в тему.
//   {action:'sync'}           — удалить сообщения по скрытым/истёкшим событиям (идемпотентно, любой пользователь).
// v10 (заход 86): regionContains проверяет по настоящим границам областей (regions.ts), а не по рамкам.
// v9 (заход 80): post — только для вошедших через Telegram (не анонимных); область сверяется с координатами события (regionContains).
// v7 (заход 72): сообщение уходит ТОЛЬКО в тему области события (REGION_THREADS); без области — не отправляется.
// Удаление: клиент зовёт sync, и ещё раз в 30 с зовёт pg_cron (заголовок x-cron-secret, проверка через vault, SQL 0010).
// Секреты: TELEGRAM_BOT_TOKEN (есть). Необязательный: TELEGRAM_CHAT_ID (-1004374945492).
import { createClient } from 'npm:@supabase/supabase-js@2'
import { buildExpiredMessage, buildMessage, canDelete, geoKey, isNotifyType, REGION_THREADS, regionContains, sanitizeClientAddress, sanitizeRegion, shortAddress } from './format.ts'

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}
const UA = 'FazanUtkaMiniApp/1.0 (https://github.com/alex57111/map-profile-app-copy)'
const MAX_EVENT_AGE_MS = 5 * 60 * 1000 // сообщать можно только о свежесозданном событии
const MAX_POSTS_PER_MIN = 15           // лимит группы Telegram ≈ 20 сообщений/мин
const SYNC_BATCH = 20

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status, headers: { ...CORS, 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
  })
}

// deno-lint-ignore no-explicit-any
type Db = any

async function tg(token: string, method: string, body: Record<string, unknown>) {
  const r = await fetch(`https://api.telegram.org/bot${token}/${method}`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  })
  // deno-lint-ignore no-explicit-any
  const j: any = await r.json().catch(() => ({}))
  return { ok: !!j.ok, description: String(j.description ?? ''), result: j.result }
}

async function addressFor(db: Db, lat: number, lng: number): Promise<string | null> {
  const key = geoKey(lat, lng)
  const { data: hit } = await db.from('geocode_cache').select('address').eq('key', key).maybeSingle()
  if (hit?.address) return hit.address
  try {
    const url = `https://nominatim.openstreetmap.org/reverse?format=jsonv2&zoom=18&accept-language=ru&lat=${lat}&lon=${lng}`
    const r = await fetch(url, { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(4000) })
    if (!r.ok) {
      console.error('notify-event: Nominatim', r.status, (await r.text().catch(() => '')).slice(0, 200))
      return null
    }
    const addr = shortAddress(await r.json())
    if (addr) await db.from('geocode_cache').upsert({ key, address: addr })
    return addr
  } catch (e) {
    console.error('notify-event: геокодер недоступен', String(e))
    return null
  }
}

async function handlePost(db: Db, token: string, chatId: number, userId: string, eventId: string, clientAddress: string | null, region: string | null) {
  // Только тема своей области. Нет области (вне 5 областей / телефон не определил) → ничего не шлём.
  if (!region) return json({ status: 'skipped_no_region' })
  const regionThread = REGION_THREADS[region].thread

  const { data: ev } = await db.from('road_events')
    .select('id, author_id, type, lat, lng, created_at, expires_at').eq('id', eventId).maybeSingle()
  if (!ev) return json({ error: 'event_not_found' }, 404)
  if (ev.author_id !== userId) return json({ error: 'not_author' }, 403)
  if (!isNotifyType(ev.type)) return json({ status: 'skipped_type' })
  // Область пришла от клиента — сверяем с координатами события (по границам области, regions.ts), иначе подделкой можно писать в чужую тему.
  if (!regionContains(region, ev.lat, ev.lng)) return json({ status: 'skipped_region_mismatch' })
  if (Date.now() - Date.parse(ev.created_at) > MAX_EVENT_AGE_MS) return json({ status: 'skipped_old' })

  const since = new Date(Date.now() - 60_000).toISOString()
  const { count } = await db.from('event_tg_posts').select('event_id', { count: 'exact', head: true }).gt('posted_at', since)
  if ((count ?? 0) >= MAX_POSTS_PER_MIN) return json({ status: 'rate_limited' })

  // Бронь строки ДО отправки: повторный вызов по тому же событию упрётся в primary key (идемпотентность).
  const { error: claimErr } = await db.from('event_tg_posts')
    .insert({ event_id: ev.id, chat_id: chatId, thread_id: regionThread, message_id: 0, region_code: region })
  if (claimErr) return json({ status: 'already_posted' })

  // Сначала сервер (с кэшем); если Nominatim не отвечает на общий IP облака — адрес от телефона автора.
  const address = (await addressFor(db, ev.lat, ev.lng)) ?? clientAddress
  const res = await tg(token, 'sendMessage', {
    chat_id: chatId, message_thread_id: regionThread,
    text: buildMessage(ev.type, address, ev.lat, ev.lng),
    parse_mode: 'HTML', link_preview_options: { is_disabled: true }, disable_notification: true,
  })
  if (!res.ok) {
    await db.from('event_tg_posts').delete().eq('event_id', ev.id)
    console.error('notify-event: sendMessage', region, res.description)
    return json({ error: 'telegram_failed', detail: res.description }, 502)
  }
  await db.from('event_tg_posts').update({ message_id: res.result.message_id, address }).eq('event_id', ev.id)
  return json({ status: 'posted' })
}

// Убрать сообщение: удалить; если нельзя (старше 48 ч и т.п.) — пометить «неактуально».
// Бросает исключение только при сетевом сбое (тогда бронь возвращается и следующий sync повторит).
async function removeMessage(token: string, chatId: number, messageId: number, postedAt: Date, now: Date,
  // deno-lint-ignore no-explicit-any
  ev: any, address: string | null) {
  const del = canDelete(postedAt, now)
    ? await tg(token, 'deleteMessage', { chat_id: chatId, message_id: messageId })
    : { ok: false, description: 'too_old' }
  if (del.ok || /message to delete not found/i.test(del.description)) return
  if (ev && isNotifyType(ev.type)) {
    await tg(token, 'editMessageText', {
      chat_id: chatId, message_id: messageId, parse_mode: 'HTML',
      text: buildExpiredMessage(ev.type, address, ev.lat, ev.lng),
    })
  }
}

async function handleSync(db: Db, token: string) {
  // Только то, что действительно пора убирать (событие удалено или истекло) — старые открытые посты не заслоняют новые.
  const { data: due, error: dueErr } = await db.rpc('tg_posts_due', { p_limit: SYNC_BATCH })
  if (dueErr) { console.error('notify-event: tg_posts_due', dueErr.message); return json({ error: 'internal' }, 500) }
  // deno-lint-ignore no-explicit-any
  const rows: any[] = Array.isArray(due) ? due : []
  if (!rows.length) return json({ status: 'ok', removed: 0 })

  const now = new Date()
  let removed = 0
  for (const p of rows) {
    // Бронь: только тот, кто успел проставить removed_at, трогает сообщение.
    const { data: claimed } = await db.from('event_tg_posts')
      .update({ removed_at: now.toISOString() }).eq('event_id', p.event_id).is('removed_at', null).select('event_id')
    if (!claimed?.length) continue
    const ev = p.ev_missing ? null : { type: p.type, lat: p.lat, lng: p.lng }
    try {
      const posted = new Date(p.posted_at)
      await removeMessage(token, p.chat_id, p.message_id, posted, now, ev, p.address)
      // Региональный дубль у старых строк (v6): тем же правилом.
      if (p.region_message_id) await removeMessage(token, p.chat_id, p.region_message_id, posted, now, ev, p.address)
      removed++
    } catch (e) {
      // Сеть/Telegram недоступны — вернуть бронь, чтобы сообщение не осталось в группе навсегда.
      console.error('notify-event: сбой удаления', p.event_id, String(e))
      await db.from('event_tg_posts').update({ removed_at: null }).eq('event_id', p.event_id)
    }
  }
  return json({ status: 'ok', removed })
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS })
  if (req.method !== 'POST') return json({ error: 'method_not_allowed' }, 405)

  const token = Deno.env.get('TELEGRAM_BOT_TOKEN')
  const url = Deno.env.get('SUPABASE_URL')
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
  if (!token || !url || !serviceKey) return json({ error: 'not_configured' }, 503)
  const chatId = Number(Deno.env.get('TELEGRAM_CHAT_ID') ?? '-1004374945492')

  const db = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } })

  let body: { action?: string; eventId?: string; address?: string; region?: string } = {}
  try { body = await req.json() } catch { return json({ error: 'bad_request' }, 400) }

  try {
    // Планировщик (pg_cron): только sync, секрет сверяется с vault внутри БД.
    const cronHeader = req.headers.get('x-cron-secret')
    if (cronHeader) {
      const { data: ok } = await db.rpc('notify_cron_ok', { p: cronHeader })
      if (ok !== true || body.action !== 'sync') return json({ error: 'unauthorized' }, 401)
      return await handleSync(db, token)
    }

    // Кто вызывает: настоящий пользователь по JWT из заголовка (анонимная сессия тоже подходит).
    const jwt = (req.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '')
    const { data: u } = jwt ? await db.auth.getUser(jwt) : { data: { user: null } }
    const userId = u?.user?.id
    if (!userId) return json({ error: 'unauthorized' }, 401)

    if (body.action === 'post' && typeof body.eventId === 'string') {
      if (u.user?.is_anonymous) return json({ error: 'telegram_login_required' }, 403)
      return await handlePost(db, token, chatId, userId, body.eventId, sanitizeClientAddress(body.address), sanitizeRegion(body.region))
    }
    if (body.action === 'sync') return await handleSync(db, token)
    return json({ error: 'bad_request' }, 400)
  } catch (e) {
    console.error('notify-event: сбой', String(e))
    return json({ error: 'internal' }, 500)
  }
})
