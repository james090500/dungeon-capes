import { Buffer } from 'node:buffer'

const MAX_HEADER_BYTES = 64 * 1024
const MAX_BODY_BYTES = 8 * 1024 * 1024
const REDIRECTS = new Set([301, 302, 303, 307, 308])
const TOKEN = /^[!#$%&'*+.^_`|~0-9A-Za-z-]+$/

// Consume a TCP byte stream without assuming that packets align with HTTP
// headers, chunk boundaries, or UTF-8 characters.
class ByteReader {
    constructor(reader) {
        this.reader = reader
        this.buffer = Buffer.alloc(0)
    }

    async fill() {
        while (!this.buffer.length) {
            const { done, value } = await this.reader.read()
            if (done) return false
            this.buffer = Buffer.from(value)
        }
        return true
    }

    async line(limit = MAX_HEADER_BYTES) {
        const parts = []
        let length = 0
        while (await this.fill()) {
            const end = this.buffer.indexOf(10)
            const size = end === -1 ? this.buffer.length : end + 1
            length += size
            if (length > limit)
                throw new Error('HTTP header or chunk line too large')
            parts.push(this.buffer.subarray(0, size))
            this.buffer = this.buffer.subarray(size)
            if (end !== -1) {
                const line = Buffer.concat(parts, length)
                if (line.length < 2 || line[line.length - 2] !== 13) {
                    throw new Error('Invalid HTTP line ending')
                }
                return line.subarray(0, -2).toString('latin1')
            }
        }
        throw new Error('Unexpected end of HTTP stream')
    }

    async exact(length) {
        if (length > MAX_BODY_BYTES) throw new Error('HTTP body too large')
        const out = Buffer.alloc(length)
        let offset = 0
        while (offset < length && (await this.fill())) {
            const count = Math.min(length - offset, this.buffer.length)
            this.buffer.copy(out, offset, 0, count)
            this.buffer = this.buffer.subarray(count)
            offset += count
        }
        if (offset !== length) throw new Error('Truncated HTTP body')
        return out
    }

    async rest() {
        const parts = []
        let length = 0
        while (await this.fill()) {
            length += this.buffer.length
            if (length > MAX_BODY_BYTES) throw new Error('HTTP body too large')
            parts.push(this.buffer)
            this.buffer = Buffer.alloc(0)
        }
        return Buffer.concat(parts, length)
    }
}

async function readHeaders(bytes) {
    const headers = new Headers()
    let budget = MAX_HEADER_BYTES
    for (;;) {
        const line = await bytes.line(budget)
        budget -= line.length + 2
        if (!line) return headers
        const colon = line.indexOf(':')
        const name = line.slice(0, colon)
        if (colon < 1 || !TOKEN.test(name))
            throw new Error('Invalid HTTP header')
        headers.append(name, line.slice(colon + 1).trim())
    }
}

async function readChunked(bytes) {
    const chunks = []
    let length = 0
    for (;;) {
        const line = await bytes.line()
        const hex = line.split(';', 1)[0].trim()
        if (!/^[0-9a-f]+$/i.test(hex))
            throw new Error('Invalid HTTP chunk size')
        const size = Number.parseInt(hex, 16)
        if (!Number.isSafeInteger(size) || size > MAX_BODY_BYTES - length) {
            throw new Error('HTTP body too large')
        }
        if (!size) {
            await readHeaders(bytes) // Consume (but do not expose) trailers.
            return Buffer.concat(chunks, length)
        }
        chunks.push(await bytes.exact(size))
        length += size
        const ending = await bytes.exact(2)
        if (ending[0] !== 13 || ending[1] !== 10) {
            throw new Error('Invalid HTTP chunk ending')
        }
    }
}

async function decodeBody(body, headers) {
    const encoding = headers.get('content-encoding')?.trim().toLowerCase()
    if (!encoding || encoding === 'identity') return body
    if (encoding !== 'gzip' && encoding !== 'deflate') {
        throw new Error('Unsupported HTTP content encoding')
    }
    const reader = new Blob([body])
        .stream()
        .pipeThrough(new DecompressionStream(encoding))
        .getReader()
    try {
        const decoded = await new ByteReader(reader).rest()
        headers.delete('content-encoding')
        headers.delete('content-length')
        return decoded
    } finally {
        await reader.cancel().catch(() => {})
        reader.releaseLock()
    }
}

export async function readHttpResponse(reader, method = 'GET') {
    const bytes = new ByteReader(reader)
    let status
    let statusText
    let headers
    let interim = 0
    do {
        const line = await bytes.line()
        const match = /^HTTP\/1\.[01] ([1-5][0-9]{2})(?: (.*))?$/.exec(line)
        if (!match) throw new Error('Invalid HTTP status line')
        status = Number(match[1])
        statusText = match[2] ?? ''
        headers = await readHeaders(bytes)
        if (status === 101)
            throw new Error('Protocol upgrades are not supported')
        if (++interim > 10) throw new Error('Too many HTTP interim responses')
    } while (status < 200)

    let body = null
    if (method !== 'HEAD' && ![204, 205, 304].includes(status)) {
        const transferEncoding = headers.get('transfer-encoding')
        const contentLength = headers.get('content-length')
        if (transferEncoding) {
            if (
                transferEncoding.toLowerCase().trim() !== 'chunked' ||
                contentLength !== null
            ) {
                throw new Error(
                    'Unsupported or ambiguous HTTP response framing',
                )
            }
            body = await readChunked(bytes)
            headers.delete('transfer-encoding')
        } else if (contentLength !== null) {
            if (!/^\d+$/.test(contentLength.trim()))
                throw new Error('Invalid HTTP content length')
            const size = Number(contentLength)
            if (!Number.isSafeInteger(size))
                throw new Error('HTTP body too large')
            body = await bytes.exact(size)
        } else {
            body = await bytes.rest()
        }
        body = await decodeBody(body, headers)
    }
    // Hop-by-hop headers refer to the upstream connection, not this Response.
    headers.delete('connection')
    headers.delete('keep-alive')
    headers.delete('trailer')
    headers.delete('transfer-encoding')
    return new Response(body, { status, statusText, headers })
}

// Deliberately one connection per request. There is no automatic retry or
// switch of transports, especially for non-idempotent requests.
export async function socketRequest(input, options = {}, connector) {
    const url = new URL(input)
    if (url.protocol !== 'https:' || url.username || url.password) {
        throw new TypeError(
            'Socket transport requires an HTTPS URL without credentials',
        )
    }
    const method = (options.method ?? 'GET').toUpperCase()
    if (!TOKEN.test(method)) throw new TypeError('Invalid HTTP method')
    if (options.redirect && !['error', 'manual'].includes(options.redirect)) {
        throw new TypeError('Socket transport does not follow redirects')
    }

    const headers = new Headers(options.headers)
    headers.set('Host', url.host)
    headers.set('Connection', 'close')
    headers.set('Accept-Encoding', 'identity')
    for (const name of [
        'transfer-encoding',
        'upgrade',
        'expect',
        'proxy-authorization',
        'proxy-connection',
        'te',
        'trailer',
        'keep-alive',
    ]) {
        headers.delete(name)
    }

    if (
        options.body != null &&
        typeof options.body !== 'string' &&
        !(options.body instanceof Uint8Array) &&
        !(options.body instanceof ArrayBuffer)
    ) {
        throw new TypeError('Unsupported socket request body')
    }
    if (options.body != null && ['GET', 'HEAD'].includes(method)) {
        throw new TypeError('GET and HEAD cannot contain a request body')
    }
    const body =
        options.body == null ? Buffer.alloc(0) : Buffer.from(options.body)
    headers.delete('content-length')
    if (options.body != null || ['POST', 'PUT', 'PATCH'].includes(method)) {
        headers.set('Content-Length', String(body.length))
    }
    const head = [
        method + ' ' + url.pathname + url.search + ' HTTP/1.1',
        ...Array.from(headers, ([name, value]) => name + ': ' + value),
        '',
        '',
    ].join('\r\n')

    const signal = options.signal ?? AbortSignal.timeout(30_000)
    signal.throwIfAborted()
    const connect = connector ?? (await import('cloudflare:sockets')).connect
    signal.throwIfAborted()
    const socket = connect(
        {
            hostname: url.hostname,
            port: Number(url.port || 443),
        },
        { secureTransport: 'on' },
    )
    socket.closed.catch(() => {})

    let reader
    let writer
    let onAbort
    let closePromise
    const close = () => (closePromise ??= socket.close().catch(() => {}))
    const aborted = new Promise((_, reject) => {
        onAbort = () => {
            reject(signal.reason)
            void close()
        }
        signal.addEventListener('abort', onAbort, { once: true })
        if (signal.aborted) onAbort()
    })
    const operation = async () => {
        await socket.opened
        signal.throwIfAborted()
        writer = socket.writable.getWriter()
        await writer.write(Buffer.concat([Buffer.from(head, 'latin1'), body]))
        writer.releaseLock()
        writer = undefined

        reader = socket.readable.getReader()
        const response = await readHttpResponse(reader, method)
        if (
            options.redirect !== 'manual' &&
            REDIRECTS.has(response.status) &&
            response.headers.has('location')
        ) {
            throw new Error('HTTP redirects are not allowed')
        }
        return response
    }
    try {
        return await Promise.race([operation(), aborted])
    } finally {
        signal.removeEventListener('abort', onAbort)
        reader?.releaseLock()
        writer?.releaseLock()
        await close()
    }
}

export function createTransport(mode = 'fetch') {
    if (mode === 'fetch') return (url, options) => fetch(url, options)
    if (mode === 'tcp') return socketRequest
    throw new TypeError('HTTP_TRANSPORT must be fetch or tcp')
}
