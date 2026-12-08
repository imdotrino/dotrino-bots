/**
 * LA ESCALERA DE TRANSPORTE COMPLETA (CLAUDE.md, regla dura 2026-12-08): WebRTC encendido
 * (en Node lo pone `@dotrino/webrtc`, en optionalDependencies), Bluetooth y red local. Donde
 * no hay con qué (BlueZ solo en Linux, un VPS sin radio), el pilar sigue sin ellos.
 *
 * QUIÉN PUEDE HACERLE NEGOCIAR UN CANAL DIRECTO A UN BOT: solo un token que se identificó
 * con su llave ante el proxio (el pilar sabe su pubkey). Negociar arranca DTLS/ICE/SCTP, o
 * sea código que parsea red no confiable, y eso no lo dispara un token anónimo. Los bots no
 * tienen perfil con cajón `transport`, así que no hay TURN ni buzón del perfil que pasarles.
 *
 * @returns {{ options: { bluetooth: true, lan: true, acceptDirectFrom: (token: string) => boolean }, bind: <T extends { pubkeyOfToken?: (token: string) => string | null }>(client: T) => T }}
 */
export function directLadder () {
  /** @type {{ pubkeyOfToken?: (token: string) => string | null } | null} */
  let client = null
  return {
    options: {
      bluetooth: true,
      lan: true,
      acceptDirectFrom: (token) => !!client?.pubkeyOfToken?.(token)
    },
    bind (c) { client = c; return c }
  }
}
