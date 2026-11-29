import { EventEmitter } from 'node:events'
import { Readable } from 'node:stream'

export function openRequest(relay, url, { method = 'GET', body, headers, ip = '192.168.1.2', onData } = {}) {
  const req = Object.assign(Readable.from(body === undefined ? [] : [Buffer.from(body)]), {
    url,
    method,
    headers: Object.fromEntries(new Headers(headers ?? (body === undefined ? {} : { 'content-type': 'application/json' }))),
    socket: { remoteAddress: ip },
  })
  const res = Object.assign(new EventEmitter(), {
    status: 0,
    body: '',
    writeHead(status, headers) {
      Object.assign(this, { status, headers })
      return this
    },
    write(chunk) {
      this.body += chunk
      onData?.(chunk)
    },
    end(chunk) {
      if (chunk !== undefined) this.write(chunk)
      this.emit('end')
    },
  })
  const finished = new Promise(resolve => res.once('end', () =>
    resolve(new Response(res.body, { status: res.status, headers: res.headers }))))
  relay(req, res, () => res.writeHead(404).end())
  return { close: () => res.emit('close'), finished }
}

export function request(relay, url, options) {
  return openRequest(relay, url, options).finished
}

export async function readState(response) {
  return JSON.parse((await response.json()).state)
}
