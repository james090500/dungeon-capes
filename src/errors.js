export class OnboardingError extends Error {
    constructor(message, options) {
        super(message, options)
        this.name = 'OnboardingError'
    }
}

// Only accept short, code-like values; never dump raw upstream responses.
export function errorCode(value) {
    if (typeof value === 'number' && Number.isSafeInteger(value))
        return String(value)
    if (
        typeof value === 'string' &&
        value.length <= 64 &&
        /^[a-zA-Z0-9_]+$/.test(value)
    )
        return value
    return undefined
}

const sensitiveKey =
    /^(?:authorization|proxy-authorization|[a-z_-]*token|[a-z_-]*ticket|[a-z_-]*secret|[a-z_-]*password|[a-z_-]*api[_-]?key|signature|licenseJWT|device[_-]?code|user[_-]?code|localTicketReference|identityValue|hardwareId)$/i

export function rememberCredentials(value, secrets) {
    if (!value || typeof value !== 'object') return
    for (const [key, item] of Object.entries(value)) {
        if (sensitiveKey.test(key) && typeof item === 'string') {
            if (item.length >= 4) secrets.add(item)
            // Also remember the credential without its authentication scheme.
            const credential = item.replace(/^(?:Bearer|Basic|[dt]=)\s*/i, '')
            if (credential.length >= 4) secrets.add(credential)
        } else if (item && typeof item === 'object') {
            rememberCredentials(item, secrets)
        }
    }
}

export function redactErrorText(value, secrets = new Set()) {
    let text = String(value)
    for (const secret of [...secrets].sort((a, b) => b.length - a.length)) {
        text = text.replaceAll(secret, '[REDACTED]')
        const encoded = encodeURIComponent(secret.toWellFormed())
        if (encoded !== secret) text = text.replaceAll(encoded, '[REDACTED]')
    }

    return (
        text
            .replace(/\b(?:Bearer|Basic)\s+[^\s"',;<>]+/gi, '[REDACTED]')
            .replace(/\bXBL3\.0\s+x=[^\s"',<>]+/gi, '[REDACTED]')
            .replace(
                /\b[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]+\b/g,
                '[REDACTED]'
            )
            .replace(
                /((?:authorization|proxy-authorization|[\w-]*token|[\w-]*ticket|[\w-]*secret|[\w-]*password|[\w-]*api[_-]?key|signature|licenseJWT|device[_-]?code|user[_-]?code|localTicketReference|identityValue|hardwareId)["']?\s*[:=]\s*)(?:"[^"]*"|'[^']*'|[^\s,;}]+)/gi,
                '$1[REDACTED]'
            )
            .replace(/[A-Za-z0-9_+/=-]{48,}/g, '[REDACTED]')
            // eslint-disable-next-line no-control-regex -- Strip control characters from log output.
            .replace(/[\x00-\x1f\x7f-\x9f]/g, ' ')
            .trim()
            .slice(0, 500)
    )
}

export function logError(context, error) {
    const name = errorCode(error?.name) ?? 'Error'
    const code = errorCode(error?.code) ?? errorCode(error?.cause?.code)
    const message =
        error instanceof OnboardingError
            ? error.message
            : name + (code ? ' (' + code + ')' : '')
    // The first line of a native stack can include sensitive error text.
    const frames =
        typeof error?.stack === 'string'
            ? error.stack.split('\n').filter((line) => /^\s+at /.test(line))
            : []
    console.error([`[${context}] ${message}`, ...frames].join('\n'))
}
