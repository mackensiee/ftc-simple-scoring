// Relays the host laptop's match state to Display pages on other devices.
// Only the host laptop (loopback) may publish; anyone on the network may watch.

const MAX_BODY_BYTES = 5 * 1024 * 1024
const HEARTBEAT_MS = 15_000
const LOOPBACK = new Set(['127.0.0.1', '::1', '::ffff:127.0.0.1'])

export function isLoopback(address) {
  return LOOPBACK.has(address ?? '')
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let size = 0
    const chunks = []
    req.on('data', chunk => {
      size += chunk.length
      if (size > MAX_BODY_BYTES) {
        reject(Object.assign(new Error('Payload too large'), { status: 413 }))
        req.destroy()
        return
      }
      chunks.push(chunk)
    })
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')))
    req.on('error', reject)
  })
}

function parseState(raw) {
  try {
    const value = JSON.parse(raw)
    const valid = value && typeof value === 'object' && typeof value.updatedAt === 'number' && typeof value.generation === 'string'
    return valid ? value : null
  } catch {
    return null
  }
}

export function createRelay({ now = () => Date.now() } = {}) {
  let latest = null
  let latestUpdatedAt = -1
  const watchers = new Set()

  function frame() {
    return `data: ${JSON.stringify({ now: now(), state: latest })}\n\n`
  }

  async function publish(req, res) {
    if (!isLoopback(req.socket.remoteAddress)) {
      res.writeHead(403).end('Only the host laptop can publish scores.')
      return
    }
    let raw
    try {
      raw = await readBody(req)
    } catch (error) {
      res.writeHead(error.status ?? 400).end('Could not read request.')
      return
    }
    const state = parseState(raw)
    if (!state) {
      res.writeHead(400).end('Invalid state.')
      return
    }
    if (state.updatedAt >= latestUpdatedAt) {
      const changed = raw !== latest
      latest = raw
      latestUpdatedAt = state.updatedAt
      if (changed) watchers.forEach(watcher => watcher.write(frame()))
    }
    res.writeHead(204).end()
  }

  function watch(req, res) {
    res.writeHead(200, {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache',
      Connection: 'keep-alive',
    })
    res.write('retry: 2000\n\n')
    if (latest !== null) res.write(frame())
    const heartbeat = setInterval(() => res.write(': ping\n\n'), HEARTBEAT_MS)
    watchers.add(res)
    req.on('close', () => {
      clearInterval(heartbeat)
      watchers.delete(res)
    })
  }

  return function relay(req, res, next) {
    const path = (req.url ?? '').split('?')[0]
    if (path === '/api/state' && req.method === 'POST') return void publish(req, res)
    if (path === '/api/events' && req.method === 'GET') return watch(req, res)
    next()
  }
}

export function lanRelay() {
  const install = server => { server.middlewares.use(createRelay()) }
  return { name: 'lan-relay', configureServer: install, configurePreviewServer: install }
}
