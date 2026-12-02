// Запускает все scripts/*.test.ts по очереди (каждый — отдельным процессом).
// Новый тест подхватывается автоматически: достаточно положить файл scripts/<имя>.test.ts.
import { readdirSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

const dir = dirname(fileURLToPath(import.meta.url))
const files = readdirSync(dir).filter((f) => f.endsWith('.test.ts')).sort()
if (files.length === 0) {
  console.error('Не найдено ни одного scripts/*.test.ts')
  process.exit(1)
}

const failed = []
for (const f of files) {
  console.log(`\n=== ${f}`)
  const r = spawnSync(process.execPath, ['--experimental-strip-types', join(dir, f)], { stdio: 'inherit' })
  if (r.status !== 0) failed.push(f)
}

console.log(`\nТестовых файлов: ${files.length}, упало: ${failed.length}${failed.length ? ' → ' + failed.join(', ') : ''}`)
process.exit(failed.length ? 1 : 0)
