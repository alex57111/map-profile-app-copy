// Заход 57: проверка подписи Telegram initData (Mini App) и вспомогательные функции.
// Чистый модуль без внешних зависимостей — тестируется отдельно (verify_test.ts).
// Алгоритм (Telegram, Validating data received via the Mini App):
//   secret_key = HMAC_SHA256(key = "WebAppData", message = bot_token)
//   hash       = HEX(HMAC_SHA256(key = secret_key, message = data_check_string))
// data_check_string — все пары key=value (кроме hash), отсортированные по ключу,
// через "\n". Значения — после URL-декодирования.

export interface TgUser {
  id: number
  first_name?: string
  last_name?: string
  username?: string
  language_code?: string
}

const enc = new TextEncoder()

async function hmac(key: string | Uint8Array, data: string): Promise<Uint8Array> {
  const raw = (typeof key === 'string' ? enc.encode(key) : key) as BufferSource
  const k = await crypto.subtle.importKey('raw', raw, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
  return new Uint8Array(await crypto.subtle.sign('HMAC', k, enc.encode(data)))
}

const toHex = (b: Uint8Array) => [...b].map((x) => x.toString(16).padStart(2, '0')).join('')

function timingSafeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false
  let diff = 0
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i)
  return diff === 0
}

/**
 * Возвращает пользователя Telegram, если подпись верна, данные свежие и есть user.id;
 * иначе null. maxAgeSec — максимальный возраст auth_date (по умолчанию сутки).
 */
export async function verifyInitData(
  initData: string,
  botToken: string,
  nowSec: number = Math.floor(Date.now() / 1000),
  maxAgeSec = 86_400,
): Promise<TgUser | null> {
  if (!initData || initData.length > 8_192 || !botToken) return null
  const params = new URLSearchParams(initData)
  const hash = params.get('hash')
  if (!hash || !/^[0-9a-f]{64}$/.test(hash)) return null
  params.delete('hash')

  const dataCheckString = [...params.entries()]
    .map(([k, v]) => `${k}=${v}`)
    .sort()
    .join('\n')
  const secretKey = await hmac('WebAppData', botToken)
  const calc = toHex(await hmac(secretKey, dataCheckString))
  if (!timingSafeEqual(calc, hash)) return null

  const authDate = Number(params.get('auth_date'))
  if (!Number.isFinite(authDate) || authDate <= 0) return null
  if (nowSec - authDate > maxAgeSec) return null // просрочено
  if (authDate - nowSec > 300) return null // из будущего

  let user: unknown
  try { user = JSON.parse(params.get('user') ?? 'null') } catch { return null }
  const u = user as TgUser | null
  if (!u || typeof u.id !== 'number' || !Number.isSafeInteger(u.id) || u.id <= 0) return null
  return u
}

/** Служебный email аккаунта (письма не отправляются, подтверждение выставляется сразу). */
export function tgEmail(tgId: number): string {
  return `tg${tgId}@telegram-miniapp.local`
}

/**
 * Детерминированный пароль аккаунта — HMAC от секрета проекта (service role key)
 * и Telegram-ID. Наружу не отдаётся; пользователь пароль не знает.
 */
export async function derivePassword(secret: string, tgId: number): Promise<string> {
  return toHex(await hmac(secret, `tg-pw:${tgId}`))
}

/** Имя для профиля: «Имя Фамилия» → @username → «Водитель». */
export function displayNameOf(u: TgUser): string {
  const full = [u.first_name, u.last_name].filter(Boolean).join(' ').trim()
  return (full || (u.username ? `@${u.username}` : '') || 'Водитель').slice(0, 64)
}
