import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const skillRoot = new URL('../skills/jds-figure/', import.meta.url)
export const PLOTFIG_RESOURCE_BASE = { kind: 'directory', path: fileURLToPath(skillRoot).replaceAll('\\', '/').replace(/\/$/, '') }
export const PLOTFIG_HARNESS_POLICY = readFileSync(new URL('SKILL.md', skillRoot), 'utf8')
  .replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n/, '').trim()
