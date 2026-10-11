// Заход 65: собственные векторные тайлы (PMTiles на Cloudflare R2) — пилот для Орла.
// Включается ТОЛЬКО если задана VITE_PMTILES_URL; иначе карта работает на OSM как раньше.
// Библиотека грузится лениво (≈1 МБ), поэтому без флага в бандл основного экрана не попадает.
import type * as Leaflet from 'leaflet'

export interface PmtilesLayerInfo {
  layer: Leaflet.Layer
  /** [[minLat, minLng], [maxLat, maxLng]] — область, покрытая файлом. */
  bounds: [[number, number], [number, number]]
}

export const PMTILES_URL: string = (import.meta.env.VITE_PMTILES_URL ?? '').trim()

/** null — флаг не задан, файл недоступен/битый или нет сети: вызывающий код остаётся на OSM. */
export async function loadPmtilesLayer(): Promise<PmtilesLayerInfo | null> {
  if (!PMTILES_URL) return null
  try {
    const [{ PMTiles }, protomapsL] = await Promise.all([import('pmtiles'), import('protomaps-leaflet')])
    // Заголовок — один Range-запрос; он же проверяет, что файл доступен и CORS настроен.
    const archive = new PMTiles(PMTILES_URL)
    const header = await Promise.race([
      archive.getHeader(),
      new Promise<never>((_, rej) => setTimeout(() => rej(new Error('pmtiles header timeout')), 5000)),
    ])
    const layer = protomapsL.leafletLayer({
      url: archive, theme: 'light', lang: 'ru',
      maxDataZoom: header.maxZoom, // выше — растягиваем данные последнего зума (карта до z19)
      attribution: '© OpenStreetMap · Protomaps',
    }) as unknown as Leaflet.Layer
    return { layer, bounds: [[header.minLat, header.minLon], [header.maxLat, header.maxLon]] }
  } catch (e) {
    console.warn('PMTiles недоступны, остаёмся на OSM', e)
    return null
  }
}
