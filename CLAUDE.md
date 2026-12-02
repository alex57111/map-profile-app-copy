# CLAUDE.md — «Фазан/Утка» (Telegram Mini App)

Стек: React 18 + Vite + TypeScript, Leaflet/OSM, Supabase (Postgres + Edge Functions на Deno), Capacitor (Android), staging на GitHub Pages.

## Начало сессии
1. Прочитать `STATUS.md` (текущее состояние, правила, что ждёт Alex).
2. Прочитать верх `AGENT_LOG.md` (секция «## Статус»).
3. Полный обзор проекта: `docs/HANDOFF.md`.

Правила из `STATUS.md` действуют полностью. Ниже только то, что добавляет автоматизация.

## Команда проверки
`npm run verify` = `tsc --noEmit` + тесты + `vite build`. Запускать перед каждым коммитом. Красный verify = работа не закончена. Не отключать и не ослаблять проверки и тесты, чтобы получить зелёный результат.

## Поток работы агента
1. Работать в отдельной ветке (`claude/<кратко-что>`), в `main` напрямую не пушить.
2. Малые точечные правки, файлы целиком не переписывать.
3. Новая логика приходит с тестом (формат: `scripts/*.test.ts`, запуск `node --experimental-strip-types`, добавить в `npm test`). Чистая логика выносится в `src/lib/` — так её можно проверить без телефона.
4. После правки: `npm run verify` → коммит → пуш ветки → PR.
5. В PR описать: что изменено, как проверено, что человеку проверить на телефоне.
6. Запись в `AGENT_LOG.md` («заход N») и строка в таблицу версий — как заведено в проекте.

## Запрещено
- Менять оригинальный репозиторий `alex57111/map-profile-app`.
- Коммитить секреты (токен бота, ключи Supabase, `.env*`, кроме `.env.example`). Секреты только через GitHub Secrets / Supabase secrets.
- Применять SQL к боевой БД и деплоить Edge Functions без явного подтверждения Alex в чате.
- Трогать: `fetchRoutes`/`parseOsrmRoute`, `useEventsAhead`, `useSpeedLimit`, adapter pattern, типы `EventType`/`RoadEvent`/`EVENT_TYPE_CONFIG`.

## Что проверяет только человек
Реальный GPS внутри Telegram WebView на iPhone/Android, голос, ощущения от UI. В PR это выносить отдельным пунктом «Проверить на телефоне».
