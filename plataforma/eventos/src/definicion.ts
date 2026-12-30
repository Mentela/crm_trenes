// La entrada `@crm/eventos/definicion` (T1-550; REQ-PLA-004): cómo declara un módulo, en la definición del evento, que
// puede salir a un sistema externo (contrato 7.6.5.1; técnico 9.2.1 inc. 4). Lo que no se declara no sale. Va aparte del
// índice porque los contratos de un módulo también los importa la web: acá no puede entrar nada de Node.
import { tipoValido } from "./filtros.ts";

/** Motivo de cada evento declarado, por versión y tipo. La llena solo `eventoExterno`. */
const motivos = new Map<string, string>();
const claveDe = (tipo: string, version: number) => `${version} ${tipo}`;

/**
 * Define un evento que sale por webhook a las suscripciones externas que lo piden:
 *
 *     export const EVENTOS_DE_X = {
 *       avisoPresentado: eventoExterno({ tipo: "x.aviso-presentado", version: 1, motivo: "Por qué puede salir" }),
 *     } as const;
 *
 * Se publica como los demás: `publicar(trx, { ...EVENTOS_DE_X.avisoPresentado, datos })`. `publicar` busca la declaración
 * por tipo y versión, y no mira nada más de lo que le pasan. Vale solo para esa versión: si cambian los datos hay que
 * volver a decidir.
 *
 * Un módulo declara solo sus eventos: el prefijo del tipo es el nombre de su carpeta. Acá no se sabe quién llama, así que
 * lo comprueba `definicion.test.ts`, que lee cada contrato (T1-573).
 */
export function eventoExterno<const Tipo extends string, const Version extends number>(definicion: {
  tipo: Tipo;
  version: Version;
  /** Por qué puede salir del sistema. */
  motivo: string;
}): Readonly<{ tipo: Tipo; version: Version }> {
  const { tipo, version } = definicion;
  const motivo = typeof definicion.motivo === "string" ? definicion.motivo.trim() : "";
  if (!tipoValido(tipo) || !Number.isInteger(version) || version < 1 || !motivo) {
    throw new Error(`Un evento externo se declara con su tipo, su versión y un motivo (${tipo}, versión ${version})`);
  }
  const clave = claveDe(tipo, version);
  const anterior = motivos.get(clave);
  if (anterior !== undefined && anterior !== motivo) {
    throw new Error(`El evento ${tipo}, versión ${version}, ya está declarado externo con otro motivo`);
  }
  motivos.set(clave, motivo);
  return Object.freeze({ tipo, version });
}

/** El motivo con que se declaró externo, o `undefined` si no se declaró: entonces no sale. */
export const motivoDeExterno = (tipo: string, version: number): string | undefined =>
  motivos.get(claveDe(tipo, version));
