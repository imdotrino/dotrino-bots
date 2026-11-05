// Subpaths de los pilares que no traen declaraciones de tipos en las versiones que usa
// este repo (@dotrino/identity 0.117.2, @dotrino/update 0.6.0). Se declara SOLO lo que
// usan los bots, con la forma que tiene en el código del pilar.

declare module '@dotrino/identity/node' {
  import type { Identity as BaseIdentity } from '@dotrino/identity'
  /** Identidad headless de Node: un directorio por usuario. No es singleton. */
  export class Identity extends BaseIdentity {
    constructor(options?: { dir?: string })
    static connect(options?: { dir?: string }): Promise<Identity>
    ready(): Promise<this>
  }
  export default Identity
}

declare module '@dotrino/update/deps' {
  export function watchDependencies(opts: {
    dir: string
    name?: string
    match?: RegExp
    log?: (...args: unknown[]) => void
    onNewer?: (...args: unknown[]) => void
  }): unknown
}

