# Собственные тайлы (PMTiles на Cloudflare R2) — пилот «Орёл»

Включается переменной сборки `VITE_PMTILES_URL`. Не задана → карта на OSM, как раньше.
Внутри области файла — свои тайлы, снаружи — OSM (переключение по центру карты). Ошибка доступа к файлу → OSM.

## Что сделать (один раз)
1. Cloudflare → R2 → Create bucket (например `fazan-tiles`). Free: 10 ГБ, без платы за трафик (проверять на странице тарифов).
2. Bucket → Settings → Public access (r2.dev или свой домен) → получить URL вида `https://pub-xxxx.r2.dev`.
3. Bucket → Settings → CORS policy:
   ```json
   [{"AllowedOrigins":["*"],"AllowedMethods":["GET","HEAD"],"AllowedHeaders":["range","if-match"],"ExposeHeaders":["etag"],"MaxAgeSeconds":3000}]
   ```
   (`*` — для проверки; перед продакшеном заменить на адрес приложения.)
4. R2 → Manage API tokens → Object Read & Write на этот бакет. В GitHub репозитории → Settings → Secrets → Actions:
   `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_BUCKET`. (В чат их НЕ присылать.)
5. Actions → **build-pmtiles** → Run workflow (bbox по умолчанию — Орёл). Файл попадёт в бакет и в артефакт.
6. В настройках сборки приложения (GitHub Pages / Variables) задать `VITE_PMTILES_URL=https://pub-xxxx.r2.dev/oryol.pmtiles` и пересобрать.

## Ограничения пилота
- Библиотека `protomaps-leaflet` в режиме поддержки (новых функций не будет); для замены на MapLibre потребуется переписать слой карты.
- Дневная сборка Protomaps ищется по адресу `https://build.protomaps.com/ГГГГММДД.pmtiles` — адрес не проверен из песочницы; если workflow не нашёл файл, поправить шаг «Найти свежую дневную сборку».
- Вид стиля `light` отличается от OSM; подписи на русском (`lang: ru`), если они есть в данных.
- Данные OSM → ODbL: в подписи карты остаётся «© OpenStreetMap · Protomaps».
- Отрисовка в Telegram WebView и скорость не измерены.
