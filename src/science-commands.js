// IDs persist in settings and workspaces. Only names and slashTrigger are public commands.
function command(id, suffix, provider, legacyNames = [id]) {
  const name = `jds-${suffix}`
  return Object.freeze({
    id,
    name,
    slashTrigger: `/${name}`,
    legacyNames: Object.freeze(legacyNames),
    provider,
  })
}

const paperSuffixes = [
  'xray', 'card', 'exemplar', 'ideate', 'proposal', 'write', 'polish',
  'docx', 'refs', 'audit', 'review', 'check', 'rebuttal',
]

export const SCIENCE_COMMANDS = Object.freeze([
  command('scholar-search', 'search', 'jadense-scholar'),
  command('literature-manage', 'library', 'jadense-literature'),
  command('plotfig-sci', 'figure', 'jadense-plotfig'),
  command('slides-sci', 'slides', 'jadense-slides', []),
  ...paperSuffixes.map(suffix => command(`paper-${suffix}`, suffix, 'jadense-paper-harness')),
])

export const SCIENCE_COMMAND_BY_ID = Object.freeze(
  Object.fromEntries(SCIENCE_COMMANDS.map(spec => [spec.id, spec])),
)

const commandsByName = new Map()
for (const spec of SCIENCE_COMMANDS) {
  for (const name of [spec.name, ...spec.legacyNames]) commandsByName.set(name, spec)
}

export function scienceCommandForName(name) {
  return commandsByName.get(name)
}

// Mirror the live-session lookup in DSH's sessionSkillCatalog. A preset can mount its own registry.
async function readCommandCatalog(ctx, agent, signal) {
  const service = key => typeof ctx?.get === 'function' ? ctx.get(key) : ctx?.[key]
  try {
    const registry = service('agentPresets')?.serviceFor?.(agent, 'skills') ?? service('skills')
    if (!registry?.snapshot && !registry?.list) return null
    const workingDirectory = service('workingDirectory')
    const cwd = workingDirectory?.ensure
      ? await workingDirectory.ensure(agent, signal)
      : agent?.session?.header?.cwd || agent?.session?.cwd
    const lookup = { scope: agent, cwd, signal }
    if (registry.snapshot) return await registry.snapshot(lookup)
    return { skills: await registry.list(lookup), complete: false }
  } catch {
    signal?.throwIfAborted()
    return { skills: [], complete: false }
  }
}

/** Resolve all slash tokens in one user turn against the same catalog observation. */
export async function resolveScienceGestureNames(ctx, agent, names, signal) {
  if (!names.length) return []
  const snapshot = await readCommandCatalog(ctx, agent, signal)
  return names.map(name => {
    const spec = scienceCommandForName(name)
    if (!spec) return undefined
    // Hosts without a catalog query can still run canonical hooks, without claiming aliases.
    if (!snapshot) return name === spec.name ? spec.id : undefined
    const canonical = snapshot.skills.find(skill => skill.name === spec.name)
    if (canonical?.provider !== spec.provider || canonical.invocation?.userInvocable === false) return undefined
    if (name !== spec.name && (!snapshot.complete || snapshot.skills.some(skill => skill.name === name))) return undefined
    return spec.id
  })
}

export async function resolveScienceGestureName(ctx, agent, name, signal) {
  const [id] = await resolveScienceGestureNames(ctx, agent, [name], signal)
  return id
}
