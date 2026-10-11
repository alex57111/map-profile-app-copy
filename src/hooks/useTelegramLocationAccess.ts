import { useEffect, useState } from 'react'
import { getTelegramLocationAccess, getTelegramWebApp, type TelegramLocationAccess } from '../lib/telegram'

// Заход 56: следит за доступом Telegram к геолокации (для баннера «включите
// доступ»). Опрос раз в 2 с + событие locationManagerUpdated; вне Telegram — null.
export function useTelegramLocationAccess(): TelegramLocationAccess | null {
  const [access, setAccess] = useState<TelegramLocationAccess | null>(getTelegramLocationAccess)
  useEffect(() => {
    const read = () => {
      const next = getTelegramLocationAccess()
      setAccess((prev) => (JSON.stringify(prev) === JSON.stringify(next) ? prev : next))
    }
    read()
    const id = setInterval(read, 2_000)
    const wa = getTelegramWebApp()
    try { wa?.onEvent('locationManagerUpdated', read) } catch { /* старый клиент */ }
    return () => {
      clearInterval(id)
      try { wa?.offEvent('locationManagerUpdated', read) } catch { /* ignore */ }
    }
  }, [])
  return access
}
