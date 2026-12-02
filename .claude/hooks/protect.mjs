// PreToolUse-хук: блокирует опасные действия агента. Код выхода 2 = отказ, причина уходит агенту.
import { readFileSync } from 'node:fs'

let input = {}
try {
  input = JSON.parse(readFileSync(0, 'utf8'))
} catch {
  process.exit(0)
}

const tool = input.tool_name ?? ''
const args = input.tool_input ?? {}
const deny = (why) => {
  console.error(`Заблокировано хуком protect.mjs: ${why}`)
  process.exit(2)
}

// 1. Секретные файлы: .env, .env.local и т.п. (кроме .env.example)
const path = String(args.file_path ?? '')
if (/(^|\/)\.env(\.(?!example$)[^/]*)?$/.test(path)) {
  deny(`запись в секретный файл ${path}. Секреты хранятся в GitHub Secrets / Supabase secrets.`)
}

if (tool === 'Bash') {
  const cmd = String(args.command ?? '')
  // 2. Пуш напрямую в main
  if (/git\s+push\b[^\n;&|]*\b(main|master)\b/.test(cmd) || /git\s+push\b[^\n;&|]*\bHEAD:(main|master)\b/.test(cmd)) {
    deny('прямой пуш в main. Работай в ветке и открывай PR.')
  }
  // 3. Принудительный пуш
  if (/git\s+push\b[^\n;&|]*(--force\b|--force-with-lease\b|\s-f\b)/.test(cmd)) {
    deny('force push запрещён.')
  }
  // 4. Оригинальный репозиторий (без суффикса -copy)
  if (/alex57111\/map-profile-app(?!-copy)\b/.test(cmd)) {
    deny('оригинальный репозиторий map-profile-app не менять. Рабочий — map-profile-app-copy.')
  }
  // 5. Деструктивный SQL к БД из командной строки
  if (/\b(drop\s+(table|schema|database)|truncate\s+table)\b/i.test(cmd)) {
    deny('деструктивный SQL (DROP/TRUNCATE) только после явного подтверждения Alex.')
  }
}

process.exit(0)
