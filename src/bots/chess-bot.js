/**
 * Bot de ajedrez headless para `simple-websocket-chess`.
 *
 * HOSTEA una sala pública con el paquete @dotrino/lobby (corre
 * el motor oficial de la app, reusado tal cual), toma un asiento y deja el otro
 * libre. Cuando un HUMANO se une y se sienta, el lobby arranca la partida
 * (start:'full') y el bot juega sus turnos con latencia humana. Al terminar
 * (mate/tablas/abandono) reabre una sala nueva: SIEMPRE hay una sala pública
 * abierta esperando rival.
 *
 * La selección de movimiento es 100% programática (heurística del motor); no usa
 * DeepSeek (el ajedrez se resuelve con reglas).
 */
import { sleep, randInt } from '../core/human.js'
import { coord } from '../core/chess-engine.js'
import { registerBot, loadBotPubkeys } from '../core/registry.js'

const MOVE_THINK_MIN = 900    // pausa humana extra (la búsqueda ya consume tiempo)
const MOVE_THINK_MAX = 5000
const PAUSE_REOPEN_MS = 90000 // si el rival se va y no vuelve, reabrir sala

export class ChessBot {
  /**
   * @param {import('../types/index.js').GameBotOptions & { engineRules: import('../types/index.js').ChessRules, engine: import('../types/index.js').ChessStrategy }} o
   *   engineRules: exports de chessRules.js; engine: motor de jugada
   */
  constructor ({ lobby, identity, engineRules, engine, discoveryChannel, roomChannel, registryDir = null, nickname, log = console.log }) {
    this.lobby = lobby
    this.id = identity
    this.rules = engineRules
    this.engine = engine               // motor de jugada (stockfish/minimax/greedy/llm)
    this.discoveryChannel = discoveryChannel
    this.roomChannel = roomChannel
    this.registryDir = registryDir
    /** @type {Set<string>} */
    this.botPubkeys = new Set() // pubkeys de la flota → no jugar contra bots
    this.nickname = nickname
    /** @type {import('../types/index.js').BotLog} */
    this.log = (...a) => log(`[${nickname}]`, ...a)
    this.gameId = 'chess'
    /** @type {import('@dotrino/lobby').Room | null} */
    this.room = null
    /** @type {import('../types/index.js').ChessColor | null} */
    this.seat = null
    this._stopped = false
    this._thinking = false
    /** @type {ReturnType<typeof setTimeout> | null} */
    this._reopenTimer = null
    /** @type {ReturnType<typeof setTimeout> | null} */
    this._pauseTimer = null
    /** @type {ReturnType<typeof setInterval> | null} */
    this._presenceTimer = null
  }

  async start () {
    await this.id.setMyNickname(this.nickname)
    this._registerSelf()   // publico mi pubkey en el registro de la flota
    this._reloadRegistry()  // y cargo las de mis compañeros (para no jugar entre bots)
    // El TTL del canal en el proxy es 20 min; re-publicar cada 10 min basta para
    // mantener la sala visible. NO republicar cada pocos segundos: cada publish
    // reordena la lista y dispara 'joined' a los watchers → la app reordena las
    // salas molestamente. El registro de la flota se recarga on-demand al sentarse
    // un rival (_opponentIsBot), no hace falta un timer.
    this._presenceTimer = setInterval(() => this._republish(), 10 * 60 * 1000)
    // Reabrir la sala si la conexión reconecta con token nuevo (cambia el roomId).
    this.lobby.transport.on('reconnect', () => {
      this.log('reconnected -> reopening public room')
      this._openRoom().catch(e => this.log('reopen err', e.message))
    })
    await this._openRoom()
  }

  _registerSelf () {
    try { registerBot(this.registryDir, this.nickname, this.id.me?.publickey) } catch (_) {}
  }

  _reloadRegistry () {
    if (this.registryDir) this.botPubkeys = loadBotPubkeys(this.registryDir)
  }

  /** @returns {import('../types/index.js').ChessColor} */
  _opponentSeat () { return this.seat === 'white' ? 'black' : 'white' }

  /** ¿El asiento rival está ocupado por un bot de la flota? */
  _opponentIsBot () {
    const seat = this.room?.state?.seats?.[this._opponentSeat()]
    const pk = seat?.pubkey
    if (!pk) return false
    if (this.botPubkeys.has(pk)) return true
    // Posible carrera: releer el registro antes de concluir que NO es bot.
    this._reloadRegistry()
    return this.botPubkeys.has(pk)
  }

  _republish () {
    if (this._stopped || !this.room) return
    try {
      // SIN METADATOS: el proxio se queda `{ name, gameType }` y no se lo da a nadie,
      // así que el apodo del bot solo viajaba para él (@dotrino/lobby 0.8.0 los quitó
      // por lo mismo). Lo que ve quien busca sale del resumen, que va sellado.
      this.lobby.transport.publish(this.discoveryChannel(this.gameId))
      if (this.room.roomId) this.lobby.transport.publish(this.roomChannel(this.gameId, this.room.roomId))
    } catch (_) {}
  }

  async _openRoom () {
    if (this._stopped) return
    if (this._pauseTimer) { clearTimeout(this._pauseTimer); this._pauseTimer = null }
    // Soltar la sala anterior SIN que su evento 'closed' dispare otra reapertura
    // (this.room = null antes del leave → los handlers obsoletos se ignoran).
    const oldRoom = this.room
    this.room = null
    if (oldRoom) { try { await oldRoom.leave() } catch (_) {} }
    this.seat = Math.random() < 0.5 ? 'white' : 'black'
    const room = await this.lobby.createRoom({ playerName: this.nickname })
    this.room = room
    room.takeSeat(this.seat)
    // Solo la sala ACTUAL puede disparar acciones; eventos de salas viejas se ignoran.
    room.on('update', () => { if (this.room === room) this._onUpdate() })
    room.on('ended', () => { if (this.room === room) this._onEnded() })
    room.on('closed', () => { if (this.room === room) this._reopenSoon('closed') })
    this.log(`public room open (${room.roomId?.slice(0, 8)}…), playing as ${this.seat} with engine ${this.engine?.name || '?'}, waiting for an opponent`)
    this._republish()
    this._onUpdate()
  }

  async _onUpdate () {
    const r = this.room
    if (!r || this._stopped) return
    const st = r.state
    if (!st) return

    // Los bots NO juegan entre ellos: si el asiento rival lo ocupa un bot de la
    // flota, libero la sala (queda abierta para un humano).
    const oppSeat = st.seats?.[this._opponentSeat()]
    if (oppSeat?.pubkey && this._opponentIsBot()) {
      this.log('opponent is a bot -> not playing bot vs bot, reopening room')
      this._reopenSoon('opponent-is-a-bot')
      return
    }

    // Rival se desconectó a mitad (onSeatVacated:'pause') → reabrir si no vuelve.
    if (st.status === 'paused') {
      if (!this._pauseTimer) {
        this._pauseTimer = setTimeout(() => { this._pauseTimer = null; this._reopenSoon('pause-timeout') }, PAUSE_REOPEN_MS)
      }
      return
    } else if (this._pauseTimer) {
      clearTimeout(this._pauseTimer); this._pauseTimer = null
    }

    if (st.status === 'playing' && st.game && st.game.currentTurn === this.seat && !this._thinking) {
      this._thinking = true
      try { await this._playTurn() } catch (e) { this.log('playTurn err', /** @type {Error} */ (e).message) } finally { this._thinking = false }
    }
  }

  async _playTurn () {
    const room = this.room
    const game = room?.state?.game
    const seat = this.seat
    if (!room || !seat || !game || room.state.status !== 'playing' || game.currentTurn !== seat) return
    const move = await this.engine.bestMove(this.rules, game.board, seat, game.moveHistory || [])
    if (!move) return // sin jugadas legales → el motor declarará mate/tablas
    await sleep(randInt(MOVE_THINK_MIN, MOVE_THINK_MAX)) // "pensar"
    if (this._stopped) return
    // Revalidar que sigue siendo mi turno (el estado pudo cambiar).
    const curRoom = this.room
    const cur = curRoom?.state
    if (!curRoom || !cur || cur.status !== 'playing' || cur.game?.currentTurn !== this.seat) return
    curRoom.action({ type: 'move', from: move.from, to: move.to, piece: move.piece, captured: move.captured })
    this.log(`playing ${coord(move.from)}→${coord(move.to)}${move.captured ? ' x' : ''}`)
  }

  _onEnded () {
    const res = this.room?.state?.result
    this.log(`game over (${res?.reason || '?'}): ${res?.winner ? res.winner + ' wins' : 'draw'}`)
    this._reopenSoon('ended')
  }

  // Reabrir SOLO cuando la partida termina o la sala se cierra de verdad. Una
  // sala vacía esperando rival se queda abierta INDEFINIDAMENTE (no se reabre).
  /** @param {string} [reason] */
  _reopenSoon (reason = '?') {
    if (this._stopped || this._reopenTimer) return
    this.log(`reopening room (reason: ${reason})`)
    this._reopenTimer = setTimeout(() => {
      this._reopenTimer = null
      this._openRoom().catch(e => this.log('reopen err', e.message))
    }, randInt(4000, 9000))
  }

  async stop () {
    this._stopped = true
    if (this._reopenTimer) clearTimeout(this._reopenTimer)
    if (this._pauseTimer) clearTimeout(this._pauseTimer)
    if (this._presenceTimer) clearInterval(this._presenceTimer)
    try { await this.room?.leave() } catch (_) {}
  }
}
