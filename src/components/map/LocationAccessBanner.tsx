import { COLORS, FONT, RADIUS, SAFE_TOP } from '../ui/tokens'
import { useTelegramLocationAccess } from '../../hooks/useTelegramLocationAccess'
import { openTelegramLocationSettings } from '../../lib/telegram'

/**
 * Заход 56: баннер, если Telegram не даёт приложению геолокацию.
 * Причина «GPS не работает, плашка красная» — отказ в системном запросе Telegram
 * (getLocation → null навсегда). Кнопка вызывает openSettings() (только по тапу).
 * Вне Telegram и при нормальном доступе — ничего не рисует.
 */
export function LocationAccessBanner() {
  const a = useTelegramLocationAccess()
  if (!a || !a.inited) return null

  let text: string | null = null
  let canOpen = false
  if (a.requested && !a.granted) {
    text = 'Telegram не разрешил этому приложению геолокацию. Включите доступ — без него карта не видит вас.'
    canOpen = true
  } else if (!a.available) {
    text = 'Службы геолокации на устройстве недоступны. Включите геолокацию в настройках телефона.'
  }
  if (!text) return null

  return (
    <div style={{
      position: 'absolute', left: 12, right: 12, top: `calc(${SAFE_TOP} + 64px)`, zIndex: 450,
      backgroundColor: COLORS.mapOverlayHd, border: `1px solid ${COLORS.error}`,
      borderRadius: RADIUS.md, padding: '10px 12px', color: COLORS.textPrimary,
      fontSize: FONT.sm, display: 'flex', flexDirection: 'column', gap: 8,
    }}>
      <div>{text}</div>
      {canOpen && (
        <button
          onClick={openTelegramLocationSettings}
          style={{
            alignSelf: 'flex-start', padding: '8px 14px', borderRadius: RADIUS.md,
            border: 'none', backgroundColor: COLORS.accent, color: '#0F0F0F',
            fontSize: FONT.sm, fontWeight: 700, cursor: 'pointer',
            WebkitTapHighlightColor: 'transparent',
          }}
        >
          Открыть настройки
        </button>
      )}
      <div style={{ color: COLORS.textSecond, fontSize: FONT.xs }}>
        диагностика: init={String(a.inited)} доступно={String(a.available)} спрашивали={String(a.requested)} разрешено={String(a.granted)}
      </div>
    </div>
  )
}
