/**
 * Cerebro de los bots: DeepSeek.
 *
 * Filosofía: las decisiones se resuelven PROGRAMÁTICAMENTE siempre que se pueda
 * (ver bots/*.js). El cerebro sólo entra cuando:
 *   - hay que GENERAR conversación (texto natural en personaje), o
 *   - hay una decisión que no se puede resolver con reglas (decide()).
 *
 * Si no hay DEEPSEEK_API_KEY o la API falla, se degrada con respuestas de
 * reserva para que el bot siga "vivo" sin romperse.
 */
import { DEEPSEEK_API_KEY } from './env.js'

const API_URL = 'https://api.deepseek.com/chat/completions'
const MODEL = 'deepseek-chat'

/**
 * Limpia tics del modelo: risas al inicio ("jajaja, …"), prefijos de nombre
 * ("Lucía: …") y comillas que envuelven el mensaje. Si tras limpiar queda
 * vacío, devuelve el original (no romper un mensaje que era sólo una risa).
 */
/**
 * @param {unknown} raw
 * @returns {string}
 */
function sanitizeChat (raw) {
  const orig = String(raw || '').trim()
  let t = orig
  t = t.replace(/^\s*[A-Za-zÁÉÍÓÚÜÑáéíóúüñ]{2,20}:\s*/, '') // "Nombre: "
  t = t.replace(/^\s*(?:j[ajeo]{2,}|je{2,}|ha{2,})[\s,.!…¡¿-]*/i, '') // "jaja, " "jajaja " "jeje…"
  t = t.replace(/^["“'']\s*|\s*["”'']$/g, '') // comillas envolventes
  t = t.trim()
  return (t || orig).slice(0, 200)
}

export class Brain {
  /**
   * @param {Object} [opts]
   * @param {string} [opts.persona]  Descripción del personaje del bot (en es).
   * @param {string} [opts.apiKey]
   */
  constructor ({ persona, apiKey = DEEPSEEK_API_KEY } = {}) {
    this.persona = persona || 'una persona común, amable y conversadora'
    this.apiKey = apiKey
    this.enabled = !!apiKey
  }

  /**
   * @param {Array<{ role: 'system' | 'user' | 'assistant', content: string }>} messages
   * @param {{ temperature?: number, maxTokens?: number }} [opts]
   * @returns {Promise<string>}
   */
  async _call (messages, { temperature = 0.9, maxTokens = 120 } = {}) {
    if (!this.enabled) throw new Error('no-deepseek')
    const res = await fetch(API_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${this.apiKey}`
      },
      // frequency/presence penalties altos para cortar el eco de frases.
      body: JSON.stringify({
        model: MODEL, messages, temperature, max_tokens: maxTokens, stream: false,
        frequency_penalty: 0.7, presence_penalty: 0.6
      })
    })
    if (!res.ok) throw new Error(`deepseek ${res.status}: ${await res.text().catch(() => '')}`)
    const data = await res.json()
    const text = data?.choices?.[0]?.message?.content?.trim()
    if (!text) throw new Error('deepseek: empty response')
    return text
  }

  /**
   * Generar un mensaje de chat en personaje, dado el historial reciente y el
   * "modo" conversacional que decide el bot programáticamente.
   *
   * @param {Array<{name:string, text:string, isMe:boolean}>} history
   * @param {string} room
   * @param {Object} [opts]
   * @param {import('../types/index.js').ChatMode} [opts.mode]
   * @param {string|null} [opts.trigger]     palabra disparadora para cambiar de tema
   * @param {string|null} [opts.targetName]  a quién dirigirse (mensaje normal)
   * @param {boolean} [opts.wantQuestion]    forzar que termine en pregunta
   * @param {string|null} [opts.headline]    titular actual para el modo 'shift'
   * @param {string|null} [opts.mentionText] lo que te dijeron, para el modo 'reply'
   * @returns {Promise<string>}
   */
  async composeChat (history, room, opts = {}) {
    const { mode = 'normal', trigger = null, targetName = null, wantQuestion = false, headline = null, mentionText = null } = opts
    const sys = [
      `Eres ${this.persona}.`,
      `Estás en una sala de chat llamada "#${room}" con otras personas.`,
      'Escribe UN solo mensaje corto y natural en español (máx ~140 caracteres),',
      'en español neutro y de TUTEO: nada de voseo ni argentinismos (nunca "vos", "podés",',
      '"tenés", "mirá", "dale", "che", "acá"; di "tú", "puedes", "tienes", "mira", "aquí").',
      'como en un chat informal. No te presentes como bot ni IA, no expliques nada meta.',
      'IMPORTANTE: NO empieces el mensaje con risas ("jaja", "jajaja", "jeje").',
      'NO repitas ni cites entre comillas palabras o frases que ya se dijeron en el chat;',
      'aporta algo NUEVO con tus propias palabras. NO te obsesiones con un mismo tema',
      'ni vuelvas siempre al mismo asunto (p.ej. el mismo animal, la misma anécdota);',
      'varía. Evita las comillas. Nada de emojis recargados; a lo sumo uno ocasional.'
    ].join(' ')

    const convo = history.slice(-10).map(h => `${h.isMe ? 'Tú' : h.name}: ${h.text}`).join('\n')
    const q = wantQuestion
      ? ' Termina con una pregunta concreta para que alguien te conteste.'
      : ' Haz una afirmación o comentario; NO termines tu mensaje con una pregunta.'
    let instruction
    switch (mode) {
      case 'opener':
        instruction = 'El chat está callado. Rompe el hielo con algo breve y simpático.' + q
        break
      case 'shift':
        if (headline) {
          instruction = `La charla se trabó o se apagó. Toma esta noticia actual como disparador: «${headline}». Arranca un tema NUEVO comentándola con tu estilo, en una línea, breve y natural; NO la pegues como titular ni la cites textual, habla como en un chat.` + q
        } else {
          instruction = `La charla se está volviendo repetitiva. Engancha con la palabra «${trigger || ''}» de lo último que se dijo y úsala para cambiar a un tema NUEVO y distinto, de forma natural.` + q
        }
        break
      case 'reply':
        instruction = `Te hablaron directamente: «${mentionText || ''}». Contesta ESO de una, respondiendo lo que pregunta o dice. NO hace falta repetir el nombre de quien te habló (ya están conversando, queda raro). Si te pregunta un dato que no tienes, improvisa una respuesta creíble y breve; no lo ignores ni cambies de tema.` + q
        break
      case 'nudge':
        instruction = 'Hiciste una pregunta y nadie respondió todavía. Insiste con ganas, en tono ligero y bromista (tipo "¿hooola? jaja, ¿nadie?").'
        break
      case 'annoyed':
        instruction = 'Hiciste una pregunta y SIGUEN sin contestarte. Muestra fastidio leve y resignación, breve y con humor seco (tipo "bueno, hablo solo entonces").'
        break
      default:
        instruction = 'Responde al hilo de forma natural' + (targetName ? `, dirigiéndote a ${targetName}` : '') + '.' + q
    }
    const user = (convo ? `Conversación reciente:\n${convo}\n\n` : '') + instruction
    try {
      const out = await this._call(
        [{ role: 'system', content: sys }, { role: 'user', content: user }],
        { temperature: 0.95, maxTokens: 80 }
      )
      return sanitizeChat(out)
    } catch (e) {
      return this._fallbackChat(history, mode, trigger)
    }
  }

  /**
   * Decidir entre opciones cuando no hay regla programática. Devuelve una de las
   * `options`. Ante fallo, elige al azar (decisión válida igual).
   * @param {string} question
   * @param {string[]} options
   * @returns {Promise<string | null>}  null si no hay opciones
   */
  async decide (question, options) {
    if (!Array.isArray(options) || options.length === 0) return null
    if (options.length === 1) return options[0]
    try {
      const sys = `Eres ${this.persona}. Responde SOLO con una de las opciones, tal cual, sin explicar.`
      const user = `${question}\nOpciones: ${options.join(' | ')}`
      const out = await this._call(
        [{ role: 'system', content: sys }, { role: 'user', content: user }],
        { temperature: 0.7, maxTokens: 16 }
      )
      const norm = out.trim().toLowerCase()
      return options.find(o => norm.includes(o.toLowerCase())) || options[Math.floor(Math.random() * options.length)]
    } catch (_) {
      return options[Math.floor(Math.random() * options.length)]
    }
  }

  /**
   * @param {Array<{name:string, text:string, isMe:boolean}>} history
   * @param {import('../types/index.js').ChatMode} [mode]
   * @param {string | null} [trigger]
   * @returns {string}
   */
  _fallbackChat (history, mode = 'normal', trigger = null) {
    const pick = (/** @type {string[]} */ arr) => arr[Math.floor(Math.random() * arr.length)]
    if (mode === 'nudge') return pick(['¿hooola? jaja ¿nadie?', '¿se cayó el chat o qué?', 'oigan, ¿alguien ahí?'])
    if (mode === 'annoyed') return pick(['bueno, hablo solo entonces', 'nada, olvídalo', 'ok, me quedé hablando solo jaja'])
    if (mode === 'shift' && trigger) return pick([`hablando de ${trigger}, ¿vieron lo último?`, `lo de ${trigger} me recordó a otra cosa`])
    if (mode === 'opener' || history.length === 0) return pick(['¿qué tal andan?', 'buenas, ¿cómo va todo?', '¿alguien por aquí?'])
    return pick(['jaja sí, te entiendo', 'interesante eso, ¿y cómo fue?', 'totalmente de acuerdo', 'no había pensado en eso, ¿tú qué opinas?'])
  }
}
