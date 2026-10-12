// Заход 63: бот пишет в Telegram-группу о новых событиях и убирает сообщение, когда событие скрыто.
// Вызывается из приложения (не DB-триггером):
//   {action:'post', eventId}  — после создания события его автором: адрес (Nominatim, с кэшем) → сообщение в тему.
//   {action:'sync'}           — удалить сообщения по скрытым/истёкшим событиям (идемпотентно, любой пользователь).
// Секреты: TELEGRAM_BOT_TOKEN (есть). Необязательные: TELEGRAM_CHAT_ID (-1004374945492), TELEGRAM_THREAD_ID (8).
import { createClient } from 'npm:@supabase/supabase-js@2'
import { buildExpiredMessage, buildMessage, canDelete, geoKey, isNotifyType, REGION_THREADS, sanitizeClientAddress, sanitizeRegion, shortAddress } from './format.ts'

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

async function handlePost(db: Db, token: string, chatId: number, threadId: number | null, userId: string, eventId: string, clientAddress: string | null, region: string | null) {
  const { data: ev } = await db.from('road_events')
    .select('id, author_id, type, lat, lng, created_at, expires_at').eq('id', eventId).maybeSingle()
  if (!ev) return json({ error: 'event_not_found' }, 404)
  if (ev.author_id !== userId) return json({ error: 'not_author' }, 403)
  if (!isNotifyType(ev.type)) return json({ status: 'skipped_type' })
  if (Date.now() - Date.parse(ev.created_at) > MAX_EVENT_AGE_MS) return json({ status: 'skipped_old' })

  const since = new Date(Date.now() - 60_000).toISOString()
  const { count } = await db.from('event_tg_posts').select('event_id', { count: 'exact', head: true }).gt('posted_at', since)
  if ((count ?? 0) >= MAX_POSTS_PER_MIN) return json({ status: 'rate_limited' })

  // Бронь строки ДО отправки: повторный вызов по тому же событию упрётся в primary key (идемпотентность).
  const { error: claimErr } = await db.from('event_tg_posts')
    .insert({ event_id: ev.id, chat_id: chatId, thread_id: threadId, message_id: 0 })
  if (claimErr) return json({ status: 'already_posted' })

  // Сначала сервер (с кэшем); если Nominatim не отвечает на общий IP облака — адрес от телефона автора.
  const address = (await addressFor(db, ev.lat, ev.lng)) ?? clientAddress
  const res = await tg(token, 'sendMessage', {
    chat_id: chatId, ...(threadId ? { message_thread_id: threadId } : {}),
    text: buildMessage(ev.type, address, ev.lat, ev.lng),
    parse_mode: 'HTML', link_preview_options: { is_disabled: true }, disable_notification: true,
  })
  if (!res.ok) {
    await db.from('event_tg_posts').delete().eq('event_id', ev.id)
    console.error('notify-event: sendMessage', res.description)
    return json({ error: 'telegram_failed', detail: res.description }, 502)
  }
  await db.from('event_tg_posts').update({ message_id: res.result.message_id, address }).eq('event_id', ev.id)

  // Дубль в тему своей области. Сбой здесь не отменяет и не портит сообщение в общей теме.
  if (region) {
    try {
      const regionThread = REGION_THREADS[region].thread
      const r2 = await tg(token, 'sendMessage', {
        chat_id: chatId, message_thread_id: regionThread,
        text: buildMessage(ev.type, address, ev.lat, ev.lng),
        parse_mode: 'HTML', link_preview_options: { is_disabled: true }, disable_notification: true,
      })
      if (r2.ok) {
        await db.from('event_tg_posts')
          .update({ region_code: region, region_thread_id: regionThread, region_message_id: r2.result.message_id })
          .eq('event_id', ev.id)
      } else console.error('notify-event: sendMessage (регион)', region, r2.description)
    } catch (e) {
      console.error('notify-event: сбой регионального сообщения', region, String(e))
    }
  }
  return json({ status: 'posted' })
}

async function handleSync(db: Db, token: string) {
  const { data: posts } = await db.from('event_tg_posts')
    .select('event_id, chat_id, message_id, address, posted_at, region_message_id').is('removed_at', null).gt('message_id', 0)
    .order('posted_at', { ascending: true }).limit(100)
  if (!posts?.length) return json({ status: 'ok', removed: 0 })

  const ids = posts.map((p: { event_id: string }) => p.event_id)
  const { data: evs } = await db.from('road_events').select('id, type, lat, lng, expires_at').in('id', ids)
  // deno-lint-ignore no-explicit-any
  const byId = new Map<string, any>((evs ?? []).map((e: { id: string }) => [e.id, e]))
  const now = new Date()
  let removed = 0
  for (const p of posts) {
    if (removed >= SYNC_BATCH) break
    const ev = byId.get(p.event_id)
    const gone = !ev || (ev.expires_at && Date.parse(ev.expires_at) <= now.getTime())
    if (!gone) continue
    // Бронь: только тот, кто успел проставить removed_at, трогает сообщение.
    const { data: claimed } = await db.from('event_tg_posts')
      .update({ removed_at: now.toISOString() }).eq('event_id', p.event_id).is('removed_at', null).select('event_id')
    if (!claimed?.length) continue
    const del = canDelete(new Date(p.posted_at), now)
      ? await tg(token, 'deleteMessage', { chat_id: p.chat_id, message_id: p.message_id })
      : { ok: false, description: 'too_old' }
    if (!del.ok && ev && isNotifyType(ev.type)) {
      // Старше 48 ч (или удаление не вышло) — помечаем сообщение «неактуально».
      await tg(token, 'editMessageText', {
        chat_id: p.chat_id, message_id: p.message_id, parse_mode: 'HTML',
        text: buildExpiredMessage(ev.type, p.address, ev.lat, ev.lng),
      })
    }
    // Региональный дубль — тем же правилом (удалить; если нельзя — «неактуально»).
    if (p.region_message_id) {
      const del2 = canDelete(new Date(p.posted_at), now)
        ? await tg(token, 'deleteMessage', { chat_id: p.chat_id, message_id: p.region_message_id })
        : { ok: false, description: 'too_old' }
      if (!del2.ok && ev && isNotifyType(ev.type)) {
        await tg(token, 'editMessageText', {
          chat_id: p.chat_id, message_id: p.region_message_id, parse_mode: 'HTML',
          text: buildExpiredMessage(ev.type, p.address, ev.lat, ev.lng),
        })
      }
    }
    removed++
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
  const threadRaw = Deno.env.get('TELEGRAM_THREAD_ID') ?? '8'
  const threadId = threadRaw === '' || threadRaw === '0' ? null : Number(threadRaw)

  const db = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } })

  // Кто вызывает: настоящий пользователь по JWT из заголовка (анонимная сессия тоже подходит).
  const jwt = (req.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '')
  const { data: u } = jwt ? await db.auth.getUser(jwt) : { data: { user: null } }
  const userId = u?.user?.id
  if (!userId) return json({ error: 'unauthorized' }, 401)

  let body: { action?: string; eventId?: string; address?: string; region?: string } = {}
  try { body = await req.json() } catch { return json({ error: 'bad_request' }, 400) }

  try {
    if (body.action === 'post' && typeof body.eventId === 'string') {
      return await handlePost(db, token, chatId, threadId, userId, body.eventId, sanitizeClientAddress(body.address), sanitizeRegion(body.region))
    }
    if (body.action === 'sync') return await handleSync(db, token)
    return json({ error: 'bad_request' }, 400)
  } catch (e) {
    console.error('notify-event: сбой', String(e))
    return json({ error: 'internal' }, 500)
  }
})
