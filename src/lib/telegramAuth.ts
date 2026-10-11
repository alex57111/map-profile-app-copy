import { supabase } from './supabase'
import { getInitData, isInsideTelegram } from './telegram'
import { Sentry } from './sentry'

// Заход 57: вход через Telegram. Edge Function `telegram-auth` проверяет подпись
// initData и возвращает сессию Supabase для аккаунта «Telegram-ID» (один человек =
// один аккаунт). ЛЮБОЙ сбой (функция не развёрнута, нет секрета, сеть) → false, и
// AuthProvider входит анонимно, как раньше — приложение не ломается.
const USE_SUPABASE = import.meta.env.VITE_USE_SUPABASE === 'true'

let reported = false // в Sentry — один раз за сессию, без повторов

export async function trySignInWithTelegram(): Promise<boolean> {
  if (!USE_SUPABASE || !isInsideTelegram()) return false
  try {
    const { data, error } = await supabase.functions.invoke('telegram-auth', {
      body: { initData: getInitData() },
    })
    const s = data as { access_token?: string; refresh_token?: string } | null
    if (error || !s?.access_token || !s?.refresh_token) {
      throw new Error(error?.message ?? 'telegram-auth: нет сессии в ответе')
    }
    const { error: setErr } = await supabase.auth.setSession({
      access_token: s.access_token,
      refresh_token: s.refresh_token,
    })
    if (setErr) throw setErr
    return true
  } catch (e) {
    if (!reported) {
      reported = true
      Sentry.captureException(e, { tags: { op: 'trySignInWithTelegram' } })
    }
    return false
  }
}
