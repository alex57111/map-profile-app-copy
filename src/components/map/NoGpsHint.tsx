import { COLORS, FONT, RADIUS } from '../ui/tokens'

/**
 * Заход 57: подсказка, пока GPS не определился. События можно смотреть на карте и
 * ставить вручную — тап по карте открывает форму в выбранной точке (handleMapClick).
 * Не перехватывает касания.
 */
export function NoGpsHint() {
  return (
    <div style={{
      position: 'absolute', left: 12, right: 12, bottom: 140, zIndex: 440,
      textAlign: 'center', pointerEvents: 'none',
    }}>
      <span style={{
        display: 'inline-block', backgroundColor: COLORS.mapOverlayHd, color: COLORS.textPrimary,
        borderRadius: RADIUS.md, padding: '8px 12px', fontSize: FONT.sm,
        border: `1px solid ${COLORS.border}`,
      }}>
        GPS не определён. Нажмите на карту, чтобы добавить событие в нужном месте.
      </span>
    </div>
  )
}
