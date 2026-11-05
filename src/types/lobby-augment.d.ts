// Archivo módulo (el `export {}`): así `declare module` AMPLÍA los tipos del pilar en vez
// de sustituirlos.
export {}

// @dotrino/lobby 0.10.0: el código expone `lobby.transport` (un Transport que es un
// Emitter, con `publish`), pero `index.d.ts` no lo declara. Se completa aquí solo con lo
// que usan los bots; sobra cuando el pilar lo declare.
declare module '@dotrino/lobby' {
  interface Lobby {
    readonly transport: Transport
  }
  interface Transport extends Emitter {
    /** Anunciarse en un canal del proxio (`publish` del pilar). */
    publish (channel: string, extra?: Record<string, unknown>): Promise<unknown>
  }
}
