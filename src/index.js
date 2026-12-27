import express from 'express'
import { fileURLToPath } from 'node:url'
import { run } from './onboard.js'

const app = express()
const host = process.env.HOST || '127.0.0.1'
const port = Number(process.env.PORT || 3000)
const origin = process.env.PUBLIC_ORIGIN && new URL(process.env.PUBLIC_ORIGIN).origin

app.disable('x-powered-by')
app.use((req, res, next) => {
    res.set({
        'Cache-Control': 'no-store, no-transform',
        'Content-Security-Policy': "default-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
        'Referrer-Policy': 'no-referrer',
        'X-Content-Type-Options': 'nosniff',
    })
    next()
})

app.use(express.static(fileURLToPath(new URL('../public/', import.meta.url)), {
    cacheControl: false,
    etag: false,
    lastModified: false,
}))

app.post('/start', async (req, res) => {
    const expected = origin || req.protocol + '://' + req.get('host')
    if (req.get('origin') !== expected || req.get('X-Accept-Risk') !== 'yes') {
        return res.sendStatus(403)
    }

    const abort = new AbortController()
    res.once('close', () => abort.abort())
    res.set({
        'Content-Type': 'application/x-ndjson; charset=utf-8',
        'X-Accel-Buffering': 'no',
    })
    res.flushHeaders()

    function send(message, state = 'running') {
        if (!res.destroyed) res.write(JSON.stringify({ message, state }) + '\n')
    }

    try {
        const message = await run(abort.signal, send)
        send(message, 'complete')
    } catch (error) {
        // Never log or forward upstream response bodies or credentials.
        const status = error.message?.match(/failed \((\d{3})\)/)?.[1]
        const reason = error.message === 'Microsoft sign-in timed out'
            ? 'Microsoft sign-in expired.'
            : 'Could not finish the current step' + (status ? ' (HTTP ' + status + ')' : '') + '.'
        send(reason, 'failed')
    } finally {
        if (!res.destroyed) res.end()
    }
})

app.listen(port, host, () => {
    console.log('Dungeon Capes listening on http://' + host + ':' + port)
})
