import { useSyncExternalStore } from 'react'
import { getPinchState, subscribePinch, zoomToPercent } from '../../lib/zoomPinch'

// v2.47: пока пользователь щиплет карту, справа показывается значок размером с кнопку «+» (70.2 px)
// с процентом масштаба: минимальный зум карты = 0 %, максимальный = 100 %, шаг 10 %.
// Выезжает из-за правого края экрана влево и останавливается в 5 px от него. Касания не перехватывает.
interface Props { minZoom: number; maxZoom: number }

const SIZE = 70.2
const EDGE_GAP = 5

export function ZoomPercentBadge({ minZoom, maxZoom }: Props) {
  const { active, zoom } = useSyncExternalStore(subscribePinch, getPinchState)
  return (
    <div
      aria-hidden
      style={{
        position: 'absolute', top: '50%', right: EDGE_GAP,
        width: SIZE, height: SIZE, marginTop: -SIZE / 2, borderRadius: '50%',
        backgroundColor: 'rgba(26,26,26,0.7)', border: '1px solid rgba(255,255,255,0.35)',
        color: '#fff', fontSize: 22, fontWeight: 700,
        display: 'flex', alignItems: 'center', justifyContent: 'center',
        zIndex: 500, pointerEvents: 'none', userSelect: 'none', WebkitUserSelect: 'none',
        transform: active ? 'translateX(0)' : `translateX(${SIZE + EDGE_GAP + 10}px)`,
        opacity: active ? 1 : 0,
        transition: 'transform 0.15s ease-out, opacity 0.15s ease-out',
      }}
    >
      {zoomToPercent(zoom, minZoom, maxZoom)}%
    </div>
  )
}
