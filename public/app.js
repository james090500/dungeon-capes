const get = (id) => document.getElementById(id)
const agree = get('agree')
const heroOnly = get('heroOnly')
const start = get('start')
const output = get('output')
const device = get('device')
const clear = get('clear')
const status = get('status')

function reset() {
    output.textContent = ''
    device.hidden = true
    get('pin').textContent = ''
    status.textContent = 'Ready'
    agree.checked = false
    start.disabled = true
}
clear.onclick = reset
window.addEventListener('pagehide', reset)
agree.onchange = () => {
    start.disabled = !agree.checked
}

start.onclick = async () => {
    if (!agree.checked) return
    const selectedHeroOnly = heroOnly.checked
    reset()
    clear.disabled = agree.disabled = heroOnly.disabled = true
    status.textContent = 'Connecting'
    try {
        const response = await fetch('/start', {
            method: 'POST',
            headers: {
                'X-Accept-Risk': 'yes',
                'X-Hero-Only': selectedHeroOnly ? 'yes' : 'no',
            },
            cache: 'no-store',
        })
        if (response.status === 503) {
            output.textContent =
                'Sign-in is unavailable. The operator must configure the server credentials.'
            status.textContent = 'Unavailable'
            return
        }
        if (!response.ok) throw new Error()
        let pending = ''
        const reader = response.body
            .pipeThrough(new TextDecoderStream())
            .getReader()
        while (true) {
            const { value, done } = await reader.read()
            if (done) throw new Error()
            const lines = (pending + value).split('\n')
            pending = lines.pop()
            for (const line of lines) {
                const { message, state } = JSON.parse(line)
                const code = message.match(
                    /^Open https:\/\/www\.microsoft\.com\/link and enter code: (\S+)$/
                )
                if (code) {
                    get('pin').textContent = code[1]
                    device.hidden = false
                }
                if (/^\[1\/(?:4|8)\]/.test(message)) device.hidden = true
                output.append(message + '\n')
                output.scrollTop = output.scrollHeight
                status.textContent = state
                if (state !== 'running') return
            }
        }
    } catch {
        status.textContent = 'Interrupted'
        output.append(
            'Connection interrupted. Check your account before retrying.'
        )
    } finally {
        device.hidden = true
        clear.disabled = agree.disabled = heroOnly.disabled = false
    }
}
