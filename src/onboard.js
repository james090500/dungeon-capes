// Adapted from iraqies/dungeons2-first-login onboard.mjs @ 38e8ca3
import { Buffer } from 'node:buffer'
import { randomUUID, randomBytes, createHash } from 'node:crypto'
import { setTimeout as delay } from 'node:timers/promises'
import { createTransport } from './socket.js'
import {
    OnboardingError,
    errorCode,
    logError,
    rememberCredentials,
    redactErrorText,
} from './errors.js'
const MS_CLIENT_ID = 'c36a9fb6-4f2a-41ff-90bd-ae7cc92031eb'
const MS_DEVICE_CODE_URL =
    'https://login.microsoftonline.com/consumers/oauth2/v2.0/devicecode'
const MS_TOKEN_URL =
    'https://login.microsoftonline.com/consumers/oauth2/v2.0/token'
const MS_SCOPE = 'XboxLive.SignIn'
const DEVICE_AUTH_URL = 'https://device.auth.xboxlive.com/device/authenticate'
const USER_AUTH_URL = 'https://user.auth.xboxlive.com/user/authenticate'
const XSTS_URL = 'https://xsts.auth.xboxlive.com/xsts/authorize'

const PLAYFAB_TITLE = '83156'
const PLAYFAB_URL = `https://${PLAYFAB_TITLE}.playfabapi.com/Client/LoginWithXbox`

const D1_PLAYFAB_TITLE = 'C839E'
const D1_PLAYFAB_URL = `https://${D1_PLAYFAB_TITLE}.playfabapi.com/Client/LoginWithXbox`
const D1_LOGIN_URL = 'https://api.minecraftservices.com/dungeons/login/'
const D1_UA = 'Dungeons/++UE4+Release-4.22-CL-0 Windows/10.0.26200.1.256.64bit'

const VEX_BASE = 'https://vex.minecraftservices.com'
const VEX_CLAIM_URL = `${VEX_BASE}/spicewood/codes/claim`
const HERO_ITEM = 'SW.Item.Cosmetic.Cape.Hero'
const GAME_UA =
    'Dungeons/UE5-CL-0 (http-eventloop) WinGDK/10.0.26300.1.256.64bit'
const D2_CLIENT_SECRET = 'NjlhZmRmMjgtMGU3Mi0xEWKlKWElNAYtNDG0MmEjMLIwODAy'
const VEX_HEADERS = {
    'User-Agent': GAME_UA,
    'X-Client-Version': '1.2.2.0',
    'X-Client-Build-Number': '53772314',
    'X-Client-Protocol-Version': '12',
}

const LICENSING_URL = 'https://licensing.mp.microsoft.com/v8.0/licenseToken'

const TIMEOUT_MS = 30_000

// --- helpers -----------------------------------------------------------------

export function heroOnly(signal, log, env = {}) {
    return run(signal, log, env, { heroOnly: true })
}

export async function run(signal, log, env = {}, { heroOnly = false } = {}) {
    const transport = createTransport(env.HTTP_TRANSPORT ?? 'fetch')
    const capture = {
        auth: env.HERO_AUTH,
        body: {
            parentProductId: '9P5786PJB9RP',
            enforceSellableBy: true,
            relatedProductIds:
                '["9P5786PJB9RP","9MWC46DG1856","9ND1P202WVVJ","9NL044RH2LJG","9NGBVH72D0TQ"]',
            customDeveloperString: 'CHANGE_ME',
            beneficiaries: [
                {
                    identityValue: env.HERO_IDENTITY,
                    localTicketReference: env.HERO_REFERENCE,
                    identityType: 'Msa',
                },
            ],
        },
    }

    const sleep = (ms) => delay(ms, undefined, { signal })
    const secrets = new Set()

    async function request(
        method,
        url,
        { headers = {}, body, timeout = TIMEOUT_MS } = {}
    ) {
        rememberCredentials(headers, secrets)
        if (typeof body === 'string') {
            try {
                rememberCredentials(JSON.parse(body), secrets)
            } catch {
                rememberCredentials(
                    Object.fromEntries(new URLSearchParams(body)),
                    secrets
                )
            }
        }
        const endpoint = new URL(url)
        const label = `${method} ${endpoint.origin}${endpoint.pathname}`
        let response
        let text
        try {
            response = await transport(url, {
                method,
                redirect: 'error',
                headers: { Accept: 'application/json', ...headers },
                body,
                signal: AbortSignal.any([signal, AbortSignal.timeout(timeout)]),
            })
            text = await response.text()
        } catch (error) {
            signal.throwIfAborted()
            const code = errorCode(error?.cause?.code) ?? errorCode(error?.code)
            const reason =
                error?.name === 'TimeoutError' ? 'timed out' : 'failed'
            throw new OnboardingError(
                `${label} ${reason}${code ? ' (' + code + ')' : ''}`,
                { cause: error }
            )
        }
        let json = null
        let parsedJson = false
        try {
            if (text) {
                json = JSON.parse(text)
                parsedJson = true
            }
        } catch {
            json = null
        }
        rememberCredentials(json, secrets)
        const expected =
            (url === MS_TOKEN_URL &&
                ['authorization_pending', 'slow_down'].includes(json?.error)) ||
            (url === VEX_CLAIM_URL && response.status === 409)
        const message = `[HTTP] ${label} -> ${response.status}`
        const errorDetails = errorText(json)
        const diagnostics = responseDiagnostics(
            response,
            text,
            json,
            parsedJson
        )
        if (response.ok) console.info(message)
        else if (expected) console.info(message, errorDetails)
        else console.warn(message, errorDetails, diagnostics)
        return {
            status: response.status,
            ok: response.ok,
            json,
            text,
            errorDetails: `${errorDetails} (${diagnostics})`,
        }
    }

    function form(fields) {
        return new URLSearchParams(fields).toString()
    }

    function responseDiagnostics(response, text, json, parsedJson) {
        const contentType = response.headers
            .get('content-type')
            ?.split(';')[0]
            .trim()
        const mediaType =
            contentType && /^[\w.+-]+\/[\w.+-]+$/.test(contentType)
                ? contentType
                : 'unknown'
        const bytes = Buffer.byteLength(text, 'utf8')
        const format = !text
            ? 'empty body'
            : parsedJson
              ? 'JSON body'
              : 'non-JSON body'
        const details = [
            `${format}, ${bytes} bytes, content-type: ${mediaType}`,
        ]

        if (
            parsedJson &&
            json &&
            typeof json === 'object' &&
            !Array.isArray(json)
        ) {
            const fields = Object.keys(json)
                .filter((key) => /^[a-zA-Z_][a-zA-Z0-9_-]{0,39}$/.test(key))
                .slice(0, 15)
                .map((key) => redactErrorText(key, secrets))
            if (fields.length) details.push('JSON fields: ' + fields.join(', '))
        }

        for (const header of [
            'x-err',
            'x-xbl-error-code',
            'x-ms-error-code',
            'retry-after',
        ]) {
            const value = errorCode(response.headers.get(header))
            if (value)
                details.push(`${header}: ${redactErrorText(value, secrets)}`)
        }

        for (const header of [
            'x-ms-request-id',
            'x-request-id',
            'x-correlation-id',
        ]) {
            const value = response.headers.get(header)
            if (value && /^[a-f0-9-]{36}$/i.test(value)) {
                details.push(`${header}: ${redactErrorText(value, secrets)}`)
            }
        }
        return details.join('; ')
    }

    function errorText(json) {
        const codes = [
            json?.errorCode,
            json?.XErr,
            json?.code,
            json?.error?.code,
            json?.error,
        ]
            .map(errorCode)
            .filter(Boolean)
        const aad =
            typeof json?.error_description === 'string'
                ? json.error_description.match(/\bAADSTS\d+\b/)?.[0]
                : undefined
        if (aad) codes.push(aad)
        const messages = [
            json?.errorMessage,
            json?.ErrorMessage,
            json?.error_description,
            json?.message,
            json?.Message,
            json?.error?.message,
            typeof json?.error === 'string' && !errorCode(json.error)
                ? json.error
                : undefined,
        ].filter((value) => typeof value === 'string' && value.trim())
        const details = [...new Set([...codes, ...messages])]
            .map((value) => redactErrorText(value, secrets))
            .filter(Boolean)
        return [...new Set(details)].join(' | ') || 'No upstream error details'
    }

    async function msDeviceCodeLogin(clientId) {
        const res = await request('POST', MS_DEVICE_CODE_URL, {
            headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
            body: form({ client_id: clientId, scope: MS_SCOPE }),
        })
        const data = res.json
        if (
            res.status !== 200 ||
            !data ||
            !data.user_code ||
            typeof data.device_code !== 'string'
        ) {
            throw new OnboardingError(
                `device code request failed (${res.status}): ${res.errorDetails}`
            )
        }

        const uri = 'https://www.microsoft.com/link'
        log(`Open ${uri} and enter code: ${data.user_code}`)
        let interval = Number(data.interval) || 5
        const deadline = Date.now() + (Number(data.expires_in) || 900) * 1000
        log('Waiting for Microsoft sign-in...')
        while (Date.now() < deadline) {
            await sleep(interval * 1000)
            const tok = await request('POST', MS_TOKEN_URL, {
                headers: {
                    'Content-Type': 'application/x-www-form-urlencoded',
                },
                body: form({
                    client_id: clientId,
                    grant_type: 'urn:ietf:params:oauth:grant-type:device_code',
                    device_code: data.device_code,
                }),
            })
            const err =
                tok.json && typeof tok.json === 'object'
                    ? tok.json.error
                    : undefined
            if (
                tok.status === 200 &&
                tok.json &&
                typeof tok.json.access_token === 'string'
            )
                return tok.json
            if (err === 'authorization_pending') continue
            if (err === 'slow_down') {
                interval += 5
                continue
            }
            throw new OnboardingError(
                `Microsoft sign-in failed (${tok.status}): ${tok.errorDetails}`
            )
        }
        throw new OnboardingError('Microsoft sign-in timed out')
    }
    async function deviceSignature(privateKey, url, payload) {
        const timestamp =
            (BigInt(Math.floor(Date.now() / 1000)) + 11644473600n) * 10_000_000n
        const head = Buffer.alloc(14)
        head.writeUInt32BE(1, 0)
        head.writeBigUInt64BE(timestamp, 5)
        const signingInput = Buffer.concat([
            head,
            Buffer.from(
                `POST\0${new URL(url).pathname}\0\0${payload}\0`,
                'utf8'
            ),
        ])
        // Web Crypto returns the raw P-256 r || s bytes Xbox expects.
        const signature = await crypto.subtle.sign(
            { name: 'ECDSA', hash: 'SHA-256' },
            privateKey,
            signingInput
        )
        const out = Buffer.alloc(12 + signature.byteLength)
        out.writeUInt32BE(1, 0)
        out.writeBigUInt64BE(timestamp, 4)
        out.set(new Uint8Array(signature), 12)
        return out.toString('base64')
    }

    async function deviceAuth() {
        const { publicKey, privateKey } = await crypto.subtle.generateKey(
            { name: 'ECDSA', namedCurve: 'P-256' },
            false,
            ['sign', 'verify']
        )
        const { x, y } = await crypto.subtle.exportKey('jwk', publicKey)
        const payload = JSON.stringify({
            Properties: {
                AuthMethod: 'ProofOfPossession',
                Id: `{${randomUUID().toUpperCase()}}`,
                DeviceType: 'Win32',
                SerialNumber: `{${randomUUID().toUpperCase()}}`,
                Version: '10.0.19041.0',
                ProofKey: {
                    kty: 'EC',
                    use: 'sig',
                    alg: 'ES256',
                    crv: 'P-256',
                    x,
                    y,
                },
            },
            RelyingParty: 'http://auth.xboxlive.com',
            TokenType: 'JWT',
        })
        const res = await request('POST', DEVICE_AUTH_URL, {
            headers: {
                'Content-Type': 'application/json',
                'Cache-Control': 'no-store, must-revalidate, no-cache',
                'x-xbl-contract-version': '1',
                Signature: await deviceSignature(
                    privateKey,
                    DEVICE_AUTH_URL,
                    payload
                ),
            },
            body: payload,
        })
        if (
            res.status !== 200 ||
            !res.json ||
            typeof res.json.Token !== 'string'
        ) {
            throw new OnboardingError(
                `device.auth failed (${res.status}): ${res.errorDetails}`
            )
        }
        return res.json.Token
    }

    async function userAuth(msAccessToken, prefix) {
        const res = await request('POST', USER_AUTH_URL, {
            headers: {
                'Content-Type': 'application/json',
                'x-xbl-contract-version': '2',
            },
            body: JSON.stringify({
                Properties: {
                    AuthMethod: 'RPS',
                    SiteName: 'user.auth.xboxlive.com',
                    RpsTicket: `${prefix}${msAccessToken}`,
                },
                RelyingParty: 'http://auth.xboxlive.com',
                TokenType: 'JWT',
            }),
        })
        if (
            res.status !== 200 ||
            !res.json ||
            typeof res.json.Token !== 'string'
        ) {
            const hint =
                res.status === 401
                    ? ' (wrong RPS prefix? use d= for Prism/v2 tokens, t= for live.com MBI_SSL tokens)'
                    : ''
            throw new OnboardingError(
                `user.auth failed (${res.status})${hint}: ${res.errorDetails}`
            )
        }
        return res.json.Token
    }

    async function xsts(relyingParty, userToken, deviceToken) {
        const res = await request('POST', XSTS_URL, {
            headers: {
                'Content-Type': 'application/json',
                'x-xbl-contract-version': '1',
                'User-Agent': heroOnly ? D1_UA : GAME_UA,
            },
            body: JSON.stringify({
                RelyingParty: relyingParty,
                TokenType: 'JWT',
                Properties: {
                    DeviceToken: deviceToken,
                    SandboxId: 'RETAIL',
                    UserTokens: [userToken],
                },
            }),
        })
        if (
            res.status !== 200 ||
            !res.json ||
            typeof res.json.Token !== 'string'
        ) {
            throw new OnboardingError(
                `XSTS ${relyingParty} failed (${res.status}): ${res.errorDetails}`
            )
        }
        const xui = res.json.DisplayClaims?.xui?.[0] ?? {}
        return {
            token: res.json.Token,
            gtg: typeof xui.gtg === 'string' ? xui.gtg : '',
            xid: typeof xui.xid === 'string' ? xui.xid : '',
            xbl: `XBL3.0 x=${xui.uhs};${res.json.Token}`,
        }
    }

    // --- PlayFab + VEX -----------------------------------------------------------

    async function playfabLogin(xblToken) {
        const res = await request('POST', PLAYFAB_URL, {
            headers: {
                'Content-Type': 'application/json',
                'User-Agent': GAME_UA,
            },
            body: JSON.stringify({
                InfoRequestParameters: { GetUserAccountInfo: true },
                TitleId: PLAYFAB_TITLE,
                CreateAccount: true,
                XboxToken: xblToken,
            }),
        })
        const data = res.json?.data
        if (
            res.status !== 200 ||
            !data ||
            typeof data.SessionTicket !== 'string'
        ) {
            throw new OnboardingError(
                `PlayFab login failed (${res.status}): ${res.errorDetails}`
            )
        }
        return data
    }

    async function vexLogin(playfabTicket, platformXbl, gamertag) {
        const res = await request('POST', `${VEX_BASE}/login/playfab`, {
            headers: { ...VEX_HEADERS, 'Content-Type': 'application/json' },
            body: JSON.stringify({
                platformToken: platformXbl,
                platform: 'PC_LAUNCHER',
                playfabToken: playfabTicket,
                platformName: gamertag,
                clientSecret: D2_CLIENT_SECRET,
            }),
        })
        if (
            res.status !== 200 ||
            !res.json ||
            typeof res.json.access_token !== 'string'
        ) {
            throw new OnboardingError(
                `VEX login failed (${res.status}): ${res.errorDetails}`
            )
        }
        return res.json
    }

    function vexCall(method, path, accessToken, body) {
        const headers = {
            ...VEX_HEADERS,
            Authorization: `Bearer ${accessToken}`,
        }
        if (body !== undefined) headers['Content-Type'] = 'application/json'
        return request(method, `${VEX_BASE}${path}`, {
            headers,
            body: body !== undefined ? JSON.stringify(body) : undefined,
        })
    }

    async function d1BackendLogin(pfXbl, mcXbl, gamertag) {
        const res = await request('POST', D1_PLAYFAB_URL, {
            headers: {
                'Content-Type': 'application/json',
                'User-Agent': D1_UA,
            },
            body: JSON.stringify({
                InfoRequestParameters: { GetUserAccountInfo: true },
                TitleId: D1_PLAYFAB_TITLE,
                CreateAccount: true,
                XboxToken: pfXbl,
            }),
        })
        const payload = res.json?.data
        if (
            res.status !== 200 ||
            !payload ||
            typeof payload.SessionTicket !== 'string'
        ) {
            throw new OnboardingError(
                `D1 PlayFab login failed (${res.status}): ${res.errorDetails}`
            )
        }
        const titleCreated =
            payload.InfoResultPayload?.AccountInfo?.TitleInfo?.Created
        const login = await request('POST', D1_LOGIN_URL, {
            headers: {
                'Content-Type': 'application/json',
                'User-Agent': D1_UA,
            },
            body: JSON.stringify({
                gamerTag: gamertag,
                identityToken: null,
                loginType: 'PLAYFAB',
                namespace: 'default',
                platform: 'onestore',
                playfabToken: payload.SessionTicket,
                xtoken: mcXbl,
            }),
        })
        if (
            login.status !== 200 ||
            !login.json ||
            typeof login.json.access_token !== 'string'
        ) {
            throw new OnboardingError(
                `D1 /dungeons/login/ failed (${login.status}): ${login.errorDetails}`
            )
        }
        const d1AccessToken = login.json.access_token
        const reads = {}
        for (const path of [
            '/dungeons/seasons/ping',
            '/dungeons/progress',
            '/dungeons/challenges',
            '/dungeons/rewards',
        ]) {
            const res2 = await request(
                'GET',
                `https://api.minecraftservices.com${path}`,
                {
                    headers: {
                        Authorization: `Bearer ${d1AccessToken}`,
                        'User-Agent': D1_UA,
                    },
                }
            )
            reads[path] = res2.status
        }
        return {
            playfabId:
                typeof payload.PlayFabId === 'string' ? payload.PlayFabId : '',
            newlyCreated: Boolean(payload.NewlyCreated),
            titleCreated: typeof titleCreated === 'string' ? titleCreated : '',
            reads,
        }
    }

    async function premiumInventory(accessToken) {
        const res = await vexCall(
            'GET',
            '/spicewood/profiles/inventory',
            accessToken
        )
        const items = res.json?.premiumInventory
        const premium = Array.isArray(items)
            ? items.filter((item) => typeof item === 'string')
            : []
        return {
            status: res.status,
            premium,
            known: res.ok && Array.isArray(items),
        }
    }

    function b64urlJson(segment) {
        if (typeof segment !== 'string' || !segment) return null
        try {
            const padded = segment + '='.repeat((4 - (segment.length % 4)) % 4)
            const value = JSON.parse(
                Buffer.from(padded, 'base64url').toString('utf8')
            )
            return value && typeof value === 'object' && !Array.isArray(value)
                ? value
                : null
        } catch {
            return null
        }
    }

    function jwtPayload(token) {
        const parts = token.split('.')
        return parts.length >= 2 ? b64urlJson(parts[1]) : null
    }

    async function mintLicenseToken(profileId) {
        const file = structuredClone(capture)
        file.body.customDeveloperString = profileId
        const res = await request('POST', LICENSING_URL, {
            headers: {
                'Content-Type': 'application/json; charset=UTF-8',
                Authorization: file.auth,
                'User-Agent': 'XboxGameRuntime',
                'Cache-Control': 'no-cache',
                'MS-CV': 'TstWT7TpaUWN121Z.1.1.1.2',
            },
            body: JSON.stringify(file.body),
            timeout: 45_000,
        })
        const token = res.json?.licenseToken
        if (res.status !== 200 || typeof token !== 'string' || !token) {
            throw new OnboardingError(
                `licenseToken failed (${res.status}): ${res.errorDetails}`
            )
        }
        const payload = jwtPayload(token) || {}
        const claim = b64urlJson(payload.LicenseTokenClaim)
        if (claim && claim.customDeveloperString !== profileId) {
            throw new OnboardingError(
                'minted license token is bound to the wrong VEX profile'
            )
        }

        const hardwareId = createHash('sha256')
            .update(randomBytes(32))
            .digest('hex')

        return { licenseJWT: token, hardwareId }
    }

    async function claimHero(accessToken, profileId, inventory) {
        if (!inventory.known) return 'inventory unavailable, skipped'
        if (inventory.premium.includes(HERO_ITEM)) return 'already owned'
        if (!env.HERO_AUTH || !env.HERO_IDENTITY || !env.HERO_REFERENCE) {
            return 'no license credentials configured, skipped'
        }

        log('      Submitting Hero cape entitlement...')
        try {
            const { licenseJWT, hardwareId } = await mintLicenseToken(profileId)
            const result = await vexCall(
                'POST',
                '/spicewood/entitlement/windows',
                accessToken,
                { licenseJWT, hardwareId }
            )
            if (!result.ok)
                return 'entitlement rejected (HTTP ' + result.status + ')'
            const updated = await premiumInventory(accessToken)
            return updated.premium.includes(HERO_ITEM)
                ? 'granted'
                : 'submitted, ownership not confirmed'
        } catch (error) {
            signal.throwIfAborted()
            logError('Hero cape', error)
            return 'Secrets expired, ping @james090500 to fix.'
        }
    }

    async function onboard(msAccessToken, prefix) {
        const steps = heroOnly ? 4 : 8
        log(`[1/${steps}] Xbox device auth (ES256 proof of possession)...`)
        const deviceToken = await deviceAuth()

        log(`[2/${steps}] Xbox user auth...`)
        const userToken = await userAuth(msAccessToken, prefix)

        log(
            `[3/${steps}] XSTS tokens (PlayFab, Minecraft Services, profile)...`
        )
        const [pfXsts, mcXsts, readXsts] = await Promise.all([
            xsts('rp://playfabapi.com/', userToken, deviceToken),
            xsts('rp://api.minecraftservices.com/', userToken, deviceToken),
            xsts('http://xboxlive.com', userToken, deviceToken),
        ])
        if (!readXsts.gtg)
            throw new OnboardingError('Xbox profile did not return a gamertag')
        log(`      account: ${readXsts.gtg} (xuid ${readXsts.xid})`)

        log(
            `[4/${steps}] D1 backend login (PlayFab C839E + /dungeons/login/)...`
        )
        const d1 = await d1BackendLogin(pfXsts.xbl, mcXsts.xbl, readXsts.gtg)
        log(
            `      D1 PlayFabId ${d1.playfabId} newlyCreated=${d1.newlyCreated}`
        )
        const readStatus = Object.entries(d1.reads)
            .map(
                ([path, code]) =>
                    `${path.slice(path.lastIndexOf('/') + 1)}=${code}`
            )
            .join(' ')
        log(`      D1 reads: ${readStatus}`)

        if (heroOnly) {
            return {
                gamertag: readXsts.gtg,
                xuid: readXsts.xid,
                d1PlayfabId: d1.playfabId,
            }
        }

        log('[5/8] D2 PlayFab login (title 83156, CreateAccount)...')
        const playfab = await playfabLogin(pfXsts.xbl)
        log(
            `      PlayFabId ${playfab.PlayFabId} newlyCreated=${playfab.NewlyCreated}`
        )

        log('[6/8] VEX login via PlayFab...')
        const vex = await vexLogin(
            playfab.SessionTicket,
            mcXsts.xbl,
            readXsts.gtg
        )
        const accessToken = vex.access_token
        const profileId = typeof vex.username === 'string' ? vex.username : ''
        log(`      VEX profile ${profileId}`)

        log(
            '[7/8] First-login sequence (inventory, character, primary, inbox)...'
        )
        const inventory = await premiumInventory(accessToken)
        if (inventory.status < 200 || inventory.status >= 300) {
            log(`      warning: inventory returned ${inventory.status}`)
        }

        const characters = await vexCall(
            'GET',
            '/spicewood/characters',
            accessToken
        )
        if (
            characters.status !== 200 ||
            !Array.isArray(characters.json?.characters)
        ) {
            throw new OnboardingError(
                `characters failed (${characters.status}): ${characters.errorDetails}`
            )
        }
        const list = Array.isArray(characters.json.characters)
            ? characters.json.characters
            : []
        let characterId =
            list.length && typeof list[0]?.id === 'string' ? list[0].id : ''
        let created = false

        if (!list.length) {
            const res = await vexCall(
                'POST',
                '/spicewood/characters/online',
                accessToken,
                {
                    id: randomUUID().toUpperCase(),
                    playerType: 'PLAYER',
                    data: '',
                    skin: 'SW.Skin.Valorie',
                }
            )
            if (!res.ok || !res.json) {
                throw new OnboardingError(
                    `character creation failed (${res.status}): ${res.errorDetails}`
                )
            }
            created = true
            if (typeof res.json.id === 'string') characterId = res.json.id
            if (!characterId)
                throw new OnboardingError('character creation returned no id')

            const primary = await vexCall(
                'PUT',
                '/spicewood/profiles/characters/primary',
                accessToken,
                {
                    characterId,
                    userType: 'MAIN',
                }
            )
            if (!primary.ok) {
                throw new OnboardingError(
                    `primary character failed (${primary.status}): ${primary.errorDetails}`
                )
            }
            log(`      created character ${characterId} (primary MAIN)`)
        } else {
            log(`      existing character ${characterId}`)
        }

        const inbox = await vexCall('POST', '/inbox/messages', accessToken, {
            LanguageCode: 'en',
        })
        if (!inbox.ok) {
            log(`      warning: inbox returned ${inbox.status}`)
        }

        log('[8/8] Checking Hero cape ownership and entitlement...')
        const hero = await claimHero(accessToken, profileId, inventory)
        log('      Hero cape: ' + hero)

        return {
            gamertag: readXsts.gtg,
            xuid: readXsts.xid,
            playfabId:
                typeof playfab.PlayFabId === 'string' ? playfab.PlayFabId : '',
            d1PlayfabId: d1.playfabId,
            profileId,
            characterId,
            characterCreated: created,
            hero,
            accessToken,
        }
    }

    async function claimCode(code, accessToken) {
        const res = await request('POST', VEX_CLAIM_URL, {
            headers: {
                ...VEX_HEADERS,
                'Content-Type': 'application/json',
                Authorization: `Bearer ${accessToken}`,
            },
            body: JSON.stringify({ redeemCode: { code } }),
        })
        if (res.ok) return 'Cape code redeemed.'
        if (res.status === 409) return 'Already redeemed on this account (409).'
        throw new OnboardingError('Claim failed (' + res.status + ')')
    }

    const token = await msDeviceCodeLogin(MS_CLIENT_ID)
    const result = await onboard(token.access_token, 'd=')
    log('')
    log(`Account   : ${result.gamertag} (xuid ${result.xuid})`)
    if (heroOnly) {
        log(`D1 PlayFab: ${result.d1PlayfabId}`)
        return 'D1 onboarding complete. Hero cape ownership not confirmed; Snow Golem cape not redeemed.'
    }
    log(`PlayFab   : ${result.playfabId}`)
    log(`D1 PlayFab: ${result.d1PlayfabId}`)
    log(`VEX prof. : ${result.profileId}`)
    log(
        `Character : ${result.characterId} (${result.characterCreated ? 'created' : 'existing'})`
    )
    log('Hero cape : ' + result.hero)
    log('Redeeming ALWA-YSFR-OSTY...')
    return claimCode('ALWA-YSFR-OSTY', result.accessToken)
}
