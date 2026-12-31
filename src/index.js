import { run } from './onboard.js'
import { logError } from './errors.js'

const securityHeaders = {
    'Cache-Control': 'no-store, no-transform',
    'Content-Security-Policy':
        "default-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
    'Referrer-Policy': 'no-referrer',
    'X-Content-Type-Options': 'nosniff',
}

function secure(response) {
    const headers = new Headers(response.headers)
    for (const [name, value] of Object.entries(securityHeaders)) {
        headers.set(name, value)
    }
    return new Response(response.body, {
        status: response.status,
        statusText: response.statusText,
        headers,
    })
}

function startSession(request, env, execute = run) {
    const abort = new AbortController()
    const signal = AbortSignal.any([request.signal, abort.signal])
    const encoder = new TextEncoder()
    const heroOnly = request.headers.get('X-Hero-Only') === 'yes'

    const stream = new ReadableStream({
        start(controller) {
            function send(message, state = 'running') {
                if (!signal.aborted) {
                    controller.enqueue(
                        encoder.encode(
                            JSON.stringify({ message, state }) + '\n'
                        )
                    )
                }
            }

            // Keep the response open while the user signs in. Do not use
            // waitUntil: a disconnected client should stop the session.
            void (async () => {
                try {
                    const message = await execute(signal, send, env, {
                        heroOnly,
                    })
                    send(message, 'complete')
                } catch (error) {
                    if (signal.aborted) return
                    logError('Onboarding', error)
                    const status =
                        error.message?.match(/failed \((\d{3})\)/)?.[1]
                    const reason =
                        error.message === 'Microsoft sign-in timed out'
                            ? 'Microsoft sign-in expired.'
                            : 'Could not finish the current step' +
                              (status ? ' (HTTP ' + status + ')' : '') +
                              '.'
                    send(reason, 'failed')
                } finally {
                    if (!abort.signal.aborted) controller.close()
                }
            })()
        },
        cancel(reason) {
            abort.abort(reason)
        },
    })

    return new Response(stream, {
        headers: {
            'Content-Type': 'application/x-ndjson; charset=utf-8',
            'X-Accel-Buffering': 'no',
        },
    })
}

export function createWorker(execute = run) {
    return {
        async fetch(request, env) {
            const { pathname } = new URL(request.url)
            if (pathname === '/start') {
                if (request.method !== 'POST') {
                    return secure(
                        new Response('Method Not Allowed', {
                            status: 405,
                            headers: { Allow: 'POST' },
                        })
                    )
                }
                if (request.headers.get('X-Accept-Risk') !== 'yes') {
                    return secure(new Response('Forbidden', { status: 403 }))
                }
                return secure(startSession(request, env, execute))
            }
            if (request.method !== 'GET' && request.method !== 'HEAD') {
                return secure(
                    new Response('Method Not Allowed', {
                        status: 405,
                        headers: { Allow: 'GET, HEAD' },
                    })
                )
            }
            return secure(await env.ASSETS.fetch(request))
        },
    }
}

export default createWorker()
