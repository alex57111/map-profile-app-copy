
import { createClient } from "@supabase/supabase-js"

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL as string
const supabaseAnon = import.meta.env.VITE_SUPABASE_ANON_KEY as string

// v2.52: в режиме Supabase пустые ключи — ошибка сборки/настройки, а не тихие запросы на localhost.
// В mock-режиме (VITE_USE_SUPABASE !== 'true') клиент не используется, подстановки оставлены.
if (import.meta.env.VITE_USE_SUPABASE === "true" && (!supabaseUrl || !supabaseAnon)) {
  throw new Error("Supabase не настроен: задайте VITE_SUPABASE_URL и VITE_SUPABASE_ANON_KEY при сборке")
}

export const supabase = createClient(
  supabaseUrl ?? "http://localhost:54321",
  supabaseAnon ?? "placeholder"
)

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export const db: ReturnType<typeof createClient<any>> = supabase
