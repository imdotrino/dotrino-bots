/**
 * Instala los globals del navegador que esperan los paquetes del ecosistema
 * cuando corren en Node: `WebSocket` (paquete `ws`) y un `localStorage`
 * respaldado en archivo (para el keypair de transporte del proxy-client).
 *
 * Lo usan tanto el transporte del chat como el lobby del ajedrez.
 */
import fs from 'node:fs'
import path from 'node:path'
import WebSocket from 'ws'

/**
 * localStorage síncrono respaldado por archivo (solo lo que usan los paquetes).
 * @param {string} filePath
 * @returns {Storage}
 */
export function fileLocalStorage (filePath) {
  /** @type {Record<string, string>} */
  let data = {}
  try { if (fs.existsSync(filePath)) data = JSON.parse(fs.readFileSync(filePath, 'utf8')) || {} } catch (_) {}
  const flush = () => {
    fs.mkdirSync(path.dirname(filePath), { recursive: true })
    fs.writeFileSync(filePath, JSON.stringify(data))
  }
  return {
    getItem: (/** @type {string} */ k) => (k in data ? data[k] : null),
    setItem: (/** @type {string} */ k, /** @type {unknown} */ v) => { data[k] = String(v); flush() },
    removeItem: (/** @type {string} */ k) => { delete data[k]; flush() },
    clear: () => { data = {}; flush() },
    key: (/** @type {number} */ i) => Object.keys(data)[i] ?? null,
    get length () { return Object.keys(data).length }
  }
}

let _installed = false
/**
 * @param {string} dir  directorio del bot (ahí va `transport.json`)
 */
export function installNodeGlobals (dir) {
  if (_installed) return
  // `ws` implementa la API del WebSocket del navegador que usan los paquetes, pero sus tipos
  // son los suyos (eventos de Node): de ahí el doble cast.
  if (typeof globalThis.WebSocket === 'undefined') globalThis.WebSocket = /** @type {typeof globalThis.WebSocket} */ (/** @type {unknown} */ (WebSocket))
  // Node ≥22 expone un `localStorage` no funcional sin flag → forzamos el shim.
  globalThis.localStorage = fileLocalStorage(path.join(dir, 'transport.json'))
  _installed = true
}
