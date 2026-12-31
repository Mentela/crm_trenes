// Cuándo un texto dice lo que se omitió del Acta de Toma de Posesión (T1-611; REQ-RED-022; Ley 25.326, arts. 4 y 9). Compara
// palabras, sin contar mayúsculas, tildes, espacios ni puntuación. Cada texto se lee una sola vez, y las palabras cortadas
// («Ju an») se unen solo mientras lo unido sea el comienzo de algo que se busca: si no, un texto largo sin espacios haría armar
// miles de uniones por motivo.

/** Lo que separa las palabras: espacios, puntuación y símbolos (también U+2800, un blanco). */
const ENTRE_PALABRAS = /[\p{White_Space}\p{P}\p{S}]+/u;
/** Lo que no se ve o no cambia qué dice una palabra: tildes, controles e invisibles de Unicode. */
const SIN_IMPORTANCIA = /[\p{M}\p{C}\p{Default_Ignorable_Code_Point}]/gu;
/** Las palabras de un texto, sin contar mayúsculas ni tildes. */
const palabrasDe = (texto: string): string[] =>
  texto
    .normalize("NFKD")
    .toUpperCase()
    .normalize("NFKD")
    .split(ENTRE_PALABRAS)
    .map((p) => p.replace(SIN_IMPORTANCIA, ""))
    .filter((p) => p !== "");

/** Si el texto no tiene ninguna letra ni número: no dice nada. */
export const noDiceNada = (texto: string) => palabrasDe(texto).length === 0;

export type Lector = (texto: string) => readonly string[];
/** Las palabras de cada texto, que se separan una sola vez. */
export function lectorDePalabras(): Lector {
  const leidos = new Map<string, readonly string[]>();
  return (texto) => {
    const palabras = leidos.get(texto) ?? palabrasDe(texto);
    leidos.set(texto, palabras);
    return palabras;
  };
}

/** Lo que se busca, letra por letra en un árbol: `hijo` y `hermano` dicen qué letra puede seguir a cada una. */
class Indice {
  comparaciones = 0;
  readonly #letra = [0];
  readonly #hijo = [0];
  readonly #hermano = [0];

  #seguir(nodo: number, letra: number): number {
    for (let hijo = this.#hijo[nodo] as number; hijo !== 0; hijo = this.#hermano[hijo] as number) {
      this.comparaciones += 1;
      if (this.#letra[hijo] === letra) return hijo;
    }
    return 0;
  }

  /** Suma algo para buscar y devuelve su número: el mismo si ya estaba. */
  agregar(dicho: string): number {
    let nodo = 0;
    for (let i = 0; i < dicho.length; i += 1) {
      const letra = dicho.charCodeAt(i);
      let hijo = this.#seguir(nodo, letra);
      if (hijo === 0) {
        hijo = this.#letra.push(letra) - 1;
        this.#hijo.push(0);
        this.#hermano.push(this.#hijo[nodo] as number);
        this.#hijo[nodo] = hijo;
      }
      nodo = hijo;
    }
    return nodo;
  }

  /** Si algunas de esas palabras, enteras y seguidas, unidas dicen algo que `sirve`, aunque ahí estén cortadas de otra forma. */
  dicen(palabras: readonly string[], sirve: (numero: number) => boolean): boolean {
    return palabras.some((_, desde) => {
      let nodo = 0;
      for (let i = desde; i < palabras.length; i += 1) {
        const palabra = palabras[i] as string;
        for (let j = 0; j < palabra.length; j += 1) {
          nodo = this.#seguir(nodo, palabra.charCodeAt(j));
          if (nodo === 0) return false;
        }
        if (sirve(nodo)) return true;
      }
      return false;
    });
  }
}

/** Dice si un texto es alguno de los omitidos o lo contiene entero, por palabras enteras: «Parada Juan Pérez» con «Juan Pérez». */
export function losQueContienen(omitidos: Iterable<string>, leer: Lector): (texto: string) => boolean {
  const indice = new Indice();
  const enteros = new Set<number>();
  for (const omitido of omitidos) {
    const dicho = leer(omitido).join("");
    if (dicho !== "") enteros.add(indice.agregar(dicho));
  }
  return (texto) => indice.dicen(leer(texto), (numero) => enteros.has(numero));
}

/** Van dentro de un nombre («de la Paz») y no nombran a nadie: al mirar qué palabras van seguidas, se saltean. */
const PARTICULAS = new Set(["DE", "DEL", "LA", "LAS", "LO", "LOS", "EL", "AL", "EN", "Y", "DA", "DO", "DI"]);
/**
 * Los otros artículos, preposiciones y conjunciones que cualquier motivo necesita. «A», «e», «o» y «u» también pueden ser una
 * inicial («A. Paz»): por eso cuentan solo al lado de otra palabra del texto.
 */
const TAMPOCO_CUENTAN = new Set(["A", "E", "O", "U", "UN", "UNA", "UNOS", "UNAS", "CON", "POR", "PARA", "QUE"]);
const sinParticulas = (palabras: readonly string[]) => palabras.filter((p) => !PARTICULAS.has(p));
/**
 * Lo que un motivo no puede decir seguido: dos palabras que en el texto van seguidas, sin contar las partículas y en
 * cualquier orden, o la única que tiene. Sola no alcanza para no repetir un nombre: «Juan Pérez» no está así en «Juan Carlos
 * Pérez». Eso lo cuida la cuenta de palabras distintas de `controlDeMotivos`.
 */
function paresDe(palabras: readonly string[]): string[] {
  if (palabras.length === 1) return [...palabras];
  return palabras.slice(1).flatMap((segunda, i) => [`${palabras[i]}${segunda}`, `${segunda}${palabras[i]}`]);
}

/**
 * Si un motivo repite alguno de los textos omitidos: el texto entero, dos de sus palabras distintas que no sean partículas,
 * juntas o no y en cualquier orden, o la única que tiene. Una sola palabra en común no se detecta: «Nombraba a Pérez», con
 * «Parada de Juan Pérez».
 */
export function controlDeMotivos(omitidos: Iterable<string>, leer: Lector = lectorDePalabras()) {
  const indice = new Indice();
  const enteros: string[] = [];
  const prohibidos = new Set<number>();
  /** En qué textos está cada palabra que cuenta. */
  const textosCon = new Map<number, number[]>();
  for (const [texto, omitido] of [...new Set(omitidos)].entries()) {
    const palabras = leer(omitido);
    // Un texto sin ninguna letra ni número estaría en cualquier motivo: no dice nada.
    if (palabras.length === 0) continue;
    enteros.push(palabras.join(""));
    const suyas = sinParticulas(palabras);
    for (const par of paresDe(suyas)) prohibidos.add(indice.agregar(par));
    const distintas = new Set(suyas.filter((p) => !TAMPOCO_CUENTAN.has(p)));
    for (const palabra of distintas) {
      const numero = indice.agregar(palabra);
      if (distintas.size === 1) prohibidos.add(numero);
      const textos = textosCon.get(numero);
      if (textos) textos.push(texto);
      else textosCon.set(numero, [texto]);
    }
  }
  return {
    repite(motivo: string): boolean {
      const palabras = leer(motivo);
      const dice = palabras.join("");
      if (enteros.some((entero) => dice.includes(entero))) return true;
      const dichas = new Set<number>();
      const textosTocados = new Set<number>();
      const seRepite = (numero: number): boolean => {
        if (prohibidos.has(numero)) return true;
        if (dichas.has(numero)) return false;
        dichas.add(numero);
        return (textosCon.get(numero) ?? []).some((texto) => {
          // La segunda palabra distinta de un mismo texto.
          if (textosTocados.has(texto)) return true;
          textosTocados.add(texto);
          return false;
        });
      };
      if (indice.dicen(palabras, seRepite)) return true;
      const suyas = sinParticulas(palabras);
      return suyas.length < palabras.length && indice.dicen(suyas, seRepite);
    },
    /** Cuántas letras se compararon hasta ahora: el costo de lo anterior. */
    comparaciones: () => indice.comparaciones,
  };
}
