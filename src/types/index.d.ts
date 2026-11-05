// Formas de datos compartidas por los bots.

/** Modo conversacional con el que el bot pide un mensaje al cerebro. */
export type ChatMode = 'opener' | 'normal' | 'shift' | 'reply' | 'nudge' | 'annoyed'

/** Entrada del registro de la flota (`bots-registry/<slug>.json`). */
export interface BotRegistryEntry {
  name: string
  pubkey: string
  [meta: string]: unknown
}

/** Opciones de la línea de órdenes de `run.js` y `gen-ecosystem.js`. */
export interface CliArgs {
  app: string
  room: string
  count: number | null
  names: string[] | null
  append?: boolean
  /** ajedrez: un motor por bot */
  engines?: string[]
  /** cuarenta: nº de mesas de 2 y de 4 */
  tables2?: number
  tables4?: number
  /** cuarenta: 'host' | 'filler' */
  role?: string
  /** cuarenta: 2 | 4 */
  size?: string | number
  /** motor de jugada (cuarenta: heuristic:N) */
  engine?: string
}

/** Un bot de la flota (`bots.config.json`). */
export interface FleetBot {
  name: string
  persona: string
  app: string
  room: string
  role?: string
  size?: number
  engine?: string
}

/** Transporte de un bot: el cliente del proxio ya conectado e identificado. */
export interface BotTransport {
  client: import('@dotrino/proxy-client').WebSocketProxyClient
  token: string
  /** Repite el `identify` firmado (al reconectar cambia el token). */
  identify: () => Promise<void>
}

// ── Ajedrez ────────────────────────────────────────────────────────────────────
// Las reglas son las OFICIALES de la app (`dotrino-chess/src/utils/chessRules.js`),
// cargadas con import dinámico desde otra carpeta: aquí va la forma que usan los bots
// (la misma de `dotrino-chess/src/types.js`).

export type ChessColor = 'white' | 'black'
/** Pieza en notación FEN ('P', 'k'…); '' es casilla vacía. */
export type Piece = string
/** 8×8; fila 0 = rank 8 (negras), fila 7 = rank 1 (blancas). */
export type Board = Piece[][]
export interface Square { row: number, col: number }

/** Jugada candidata (y la que se manda al motor). */
export interface ChessMove { from: Square, to: Square, piece: Piece, captured: Piece }

/** Jugada del historial de la partida. */
export interface MoveRecord { from: Square, to: Square, piece: Piece, captured?: Piece, timestamp?: number, notation?: string, turn?: string }

/** Lo que los bots usan de `chessRules.js`. */
export interface ChessRules {
  getValidMoves (board: Board, row: number, col: number, piece: Piece, moveHistory?: MoveRecord[]): Array<Square & { enPassant?: boolean }>
  applyMove (board: Board, fromRow: number, fromCol: number, toRow: number, toCol: number): Board
  isKingInCheck (board: Board, color: ChessColor): boolean
  isCheckmate (board: Board, color: ChessColor, moveHistory?: MoveRecord[]): boolean
  hasPieceMoved (moveHistory: MoveRecord[], row: number, col: number): boolean
}

/** Estrategia de juego de un bot de ajedrez. */
export interface ChessStrategy {
  name: string
  bestMove (rules: ChessRules, board: Board, color: ChessColor, moveHistory: MoveRecord[]): Promise<ChessMove | null>
}

/** Lo que `loadChessEngine` trae de la app de ajedrez. */
export interface ChessApp {
  rules: ChessRules
  /** El motor de reglas que corre el lobby en el host. */
  makeChessEngine: (rules: ChessRules) => import('@dotrino/lobby').EngineSpec
  appDir: string
}

// ── Cuarenta ───────────────────────────────────────────────────────────────────
// Reglas y motor OFICIALES de la app (`dotrino-cuarenta/src/game/`), cargados con import
// dinámico desde otra carpeta: aquí va la forma que usan los bots.

/** Carta: { id: 'Ad', r: 'A', s: 'd', seq: 1, sum: 1 }; las figuras no suman (sum null). */
export interface Card { id: string, r: string, s: string, seq: number, sum: number | null }

/** Lo que el motor de la app deja ver a un asiento (`view`), en lo que usa el bot. */
export interface CuarentaView {
  phase: 'draw' | 'play' | 'claim' | string
  turn: string | null
  table: Card[]
  myHand?: Card[]
  lastPlay: { seat: string, card: Card } | null
  claimCardId: string | null
  carry: { value: number } | null
  draw: { total: number, picked: number, players: number, takenIndexes: number[], myPick: unknown } | null
}

/** Lo que los bots usan de `cuarentaRules.js`. */
export interface CuarentaRules {
  isValidCapture (played: Card, selected: Card[]): boolean
  isRunFrom (selected: Card[], base: number): boolean
  runTop (selected: Card[], base: number): number
  captureExists (table: Card[], played: Card): boolean
}

/** Lo que `loadCuarentaEngine` trae de la app de cuarenta. */
export interface CuarentaApp {
  rules: CuarentaRules
  /** El motor de reglas que corre el lobby en el host. */
  makeCuarentaEngine: () => import('@dotrino/lobby').EngineSpec
  /** Fija la configuración de la próxima partida (asientos activos). */
  setPendingConfig: (cfg: { activeSeats: string[] }) => void
  appDir: string
}

/** Estrategia de juego de un bot de cuarenta (`createCuarentaEngine`). */
export interface CuarentaStrategy {
  name: string
  level: number
  play (rules: CuarentaRules, view: CuarentaView): Promise<{ card: string, captured: string[] } | null>
  rob (rules: CuarentaRules, view: CuarentaView): Promise<{ captured: string[] } | null>
  carryRob (rules: CuarentaRules, view: CuarentaView): Promise<{ captured: string[] } | null>
  cut (rules: CuarentaRules, view: CuarentaView): Promise<{ index: number } | null>
}

/** Log de un bot: como console.log, con el apodo delante. */
export type BotLog = (...args: unknown[]) => void

/** Opciones comunes de los bots de juego (sobre @dotrino/lobby). */
export interface GameBotOptions {
  lobby: import('@dotrino/lobby').Lobby
  identity: import('@dotrino/identity/node').Identity
  /** (gameId) => canal de descubrimiento */
  discoveryChannel: (gameId: string) => string
  /** (gameId, roomId) => canal de la sala */
  roomChannel: (gameId: string, roomId: string) => string
  /** Carpeta del registro de la flota (null = sin registro). */
  registryDir?: string | null
  nickname: string
  log?: BotLog
}

// ── Chat ───────────────────────────────────────────────────────────────────────

/** Línea del historial que el bot recuerda (y le pasa al cerebro). */
export interface ChatLine { name: string, text: string, isMe: boolean, ts: number }

/** Otro participante de la sala, por token de transporte. */
export interface ChatMember {
  token: string
  nickname?: string
  pubkey?: string
  encryptionPubkey?: string | null
  lastSeen?: number
  /** 'bot' si su pubkey está en el registro de la flota; si no, 'human'. */
  kind?: 'bot' | 'human'
}

/** El bot hizo una pregunta y espera respuesta. */
export interface ChatAwaiting { since: number, deadline: number, attempts: number }

/** Opciones del ChatBot. */
export interface ChatBotOptions {
  identity: import('@dotrino/identity/node').Identity
  transport: BotTransport
  brain: import('../core/brain.js').Brain
  nickname: string
  room: string
  topics?: import('../core/topics.js').TopicFeed | null
  registryDir?: string | null
  log?: BotLog
}
