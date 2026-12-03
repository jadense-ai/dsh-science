import { resolveScienceGestureNames } from './science-commands.js'

const slashToken = /(?:^|\s)\/([a-z0-9]+(?:-[a-z0-9]+)*)(?=\s|$)/gi
const libraryMention = /(?:^|[\s(（【「《,，。.:：;；])@(文献管理|[a-z0-9-]+)(?=$|[\s)）】」》,，。.:：;；!！?？、])/gi

/** Read only text the user typed, with the same slash-token boundaries as DSH. */
function latestUserMessage(messages) {
  if (Array.isArray(messages)) {
    return messages.findLast(message => message?.role === 'user' && message.source?.kind === 'user')
  }
}

function* gestureNames(message, command, names) {
  if (!message) return
  const isLibrary = command.id === 'literature-manage'
  const blocks = typeof message.content === 'string'
    ? [{ type: 'text', text: message.content }]
    : message.content
  if (!Array.isArray(blocks)) return
  for (const block of blocks) {
    if (block?.type !== 'text' || typeof block.text !== 'string') continue
    if (isLibrary) {
      for (const match of block.text.matchAll(libraryMention)) {
        const name = match[1].toLowerCase()
        if (name === '文献管理' || names.includes(name)) yield name
      }
    }
    for (const match of block.text.matchAll(slashToken)) {
      const name = isLibrary ? match[1].toLowerCase() : match[1]
      if (names.includes(name)) yield name
    }
  }
}

export function hasScienceCommandGesture(messages, command, skillName = command.name) {
  return !gestureNames(latestUserMessage(messages), command, [skillName]).next().done
}

/** Suppress an active workflow for the turn when the user chose a different provider. */
export class ScienceCommandTurns {
  constructor(command) {
    this.command = command
    this.names = [command.name, ...command.legacyNames]
    this.shadowed = new WeakSet()
  }

  async shouldActivate(ctx, payload) {
    const session = payload.agent?.session
    const message = latestUserMessage(payload.messages)
    if (!session || !message) return false

    const matches = [...new Set(gestureNames(message, this.command, this.names))]
    const owned = matches.includes('文献管理') ||
      (await resolveScienceGestureNames(ctx, payload.agent, matches, payload.signal)).includes(this.command.id)
    if (matches.length && !owned) this.shadowed.add(session)
    else this.shadowed.delete(session)
    return owned
  }
}
