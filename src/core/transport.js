/**
 * Transporte headless: el cliente OFICIAL del proxy (`@dotrino/
 * proxy-client`) corriendo en Node. No se reimplementa el protocolo; sólo se
 * inyectan los globals que el paquete espera del navegador:
 *   - `WebSocket`  → el paquete `ws`.
 *   - `localStorage` → un shim respaldado en un archivo por bot (para que cada
 *      bot tenga su propio keypair de transporte estable).
 *
 * Además hace el `identify` firmado por el vault (igual que connectionStore.js
 * del messenger): liga el token efímero de la conexión a la pubkey estable del
 * bot, habilitando la cola offline y el direccionamiento por pubkey.
 */
import { PROXY_URL } from './env.js'
import { installNodeGlobals } from './node-globals.js'
import { directLadder } from './ladder.js'

/**
 * Crea y conecta el transporte para un bot, y lo identifica con su vault.
 *
 * @param {Object} opts
 * @param {import('@dotrino/identity/node').Identity} opts.identity
 * @param {string} opts.dir   Directorio de persistencia del bot.
 * @param {string} [opts.url] URL del proxy (default: PROXY_URL del .env).
 * @returns {Promise<import('../types/index.js').BotTransport>}
 */
export async function createTransport ({ identity, dir, url = PROXY_URL }) {
  installNodeGlobals(dir)
  // Import dinámico DESPUÉS de instalar los globals que el paquete usa.
  const { getWebSocketProxyClient, identitySealing } = await import('@dotrino/proxy-client')

  // La escalera completa (`./ladder.js`): WebRTC, Bluetooth y red local, con canal directo
  // solo para quien se identificó. Reconexión prácticamente ilimitada: un bot de larga
  // duración no debe rendirse tras 5 intentos.
  //
  // SELLADO (CONVENCIONES §4.1): el proxio enruta pero no cifra. `requireSealed` corta
  // en las dos direcciones, y va puesto ANTES de conectar: sin llave de cifrado no hay
  // con qué sellar, así que se para aquí en vez de arrancar hablando en claro.
  const myEncPub = await identity.getEncryptionPubkey()
  if (!myEncPub) {
    const e = /** @type {Error & { code?: string }} */ (new Error('[bots] the identity returned no encryption key: nothing can be sealed'))
    e.code = 'no-encpub'
    throw e
  }
  const ladder = directLadder()
  const client = ladder.bind(getWebSocketProxyClient({
    url, autoReconnect: true,
    maxReconnectAttempts: 100000, reconnectDelay: 4000,
    requireSealed: true,
    ...ladder.options
  }))
  client.updateConfig({ myEncPub, sealing: identitySealing(identity, { app: 'dotrino-chat' }) })

  const token = await client.connect()

  const identify = async () => {
    const publickey = identity.me?.publickey
    if (!publickey || !client.token) return
    // El sobre lo arma el pilar (`identifyAs`), que le pone el destinatario.
    await client.identifyAs({ publickey, sign: (/** @type {unknown} */ d) => identity.signData(d) })
  }
  await identify()
  // Re-identificar al reconectar (el token cambia).
  client.on('token', () => { identify().catch(() => {}) })

  return { client, token, identify }
}
