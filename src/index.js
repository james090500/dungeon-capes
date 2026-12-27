import { run } from './onboard.js'

const headers = {
    'Cache-Control': 'no-store, no-transform',
    'Content-Type': 'application/x-ndjson; charset=utf-8',
    'X-Content-Type-Options': 'nosniff',
}

export default {
    fetch(request, env) {
        const url = new URL(request.url)
        if (url.pathname !== '/start')
            return new Response(null, { status: 404 })
        if (
            request.method !== 'POST' ||
            request.headers.get('Origin') !== url.origin ||
            request.headers.get('X-Accept-Risk') !== 'yes'
        ) {
            return new Response(null, { status: 403 })
        }

        const abort = new AbortController()
        const encoder = new TextEncoder()
        const stream = new ReadableStream({
            start(controller) {
                function send(message, state = 'running') {
                    if (!abort.signal.aborted) {
                        controller.enqueue(
                            encoder.encode(
                                JSON.stringify({ message, state }) + '\n',
                            ),
                        )
                    }
                }
                run(abort.signal, send)
                    .then((message) => send(message, 'complete'))
                    .catch((error) => {
                        console.log(error)
                        // Upstream errors may contain credentials. Only expose a status number.
                        const status =
                            error.message?.match(/failed \((\d{3})\)/)?.[1]
                        const reason =
                            error.message === 'Microsoft sign-in timed out'
                                ? 'Microsoft sign-in expired.'
                                : 'Could not finish the current step' +
                                  (status ? ' (HTTP ' + status + ')' : '') +
                                  '.'
                        send(reason, 'failed')
                    })
                    .finally(() => {
                        if (!abort.signal.aborted) controller.close()
                    })
            },
            cancel() {
                abort.abort()
            },
        })
        return new Response(stream, { headers })
    },
}
