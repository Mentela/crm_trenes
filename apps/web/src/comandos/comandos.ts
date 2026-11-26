// Menú de comandos global (docs/diseno/layout-panel.md §3 y §5, tarea T0-34): la lógica pura de qué se ofrece y en
// qué orden. Sin DOM ni React; la pantalla (shell/MenuDeComandos.tsx) solo pinta lo que sale de acá.

import type { ComponentType, SVGProps } from "react";
import { normalizar, palabrasDe } from "../logica/texto.ts";

export type IdGrupo = "recientes" | "ir-a" | "alcance" | "acciones";

/** Los grupos del menú en el orden en que se muestran. */
export const GRUPOS: readonly { id: IdGrupo; nombre: string }[] = [
  { id: "recientes", nombre: "Recientes" },
  { id: "ir-a", nombre: "Ir a" },
  { id: "alcance", nombre: "Alcance" },
  { id: "acciones", nombre: "Acciones" },
];

export type IconoDeComando = ComponentType<SVGProps<SVGSVGElement>>;

export type Comando = {
  /** Único entre los comandos del menú. */
  id: string;
  /** Recientes no se declara: lo arma el menú con los destinos visitados. */
  grupo: Exclude<IdGrupo, "recientes">;
  titulo: string;
  /** Lo que acompaña en tenue: área y etapa, ramal. También se busca ahí. */
  detalle?: string;
  /** Otras formas de encontrarlo que no se ven: el código del módulo (SUC), sinónimos. */
  palabras?: readonly string[];
  /** Teclas del atajo que hace lo mismo, para mostrarlas («?», o «Ctrl», «B»). */
  atajo?: readonly string[];
  /** Crea, edita o cierra algo: no se ofrece a quien es de solo lectura (REQ-PLA-006, técnico 10.2). */
  escritura?: boolean;
  /** Lo que rige ahora (el alcance elegido): se marca y elegirlo no cambia nada. */
  actual?: boolean;
  /** Un destino de la web: el menú navega y lo recuerda en Recientes. */
  destino?: string;
  /** Lo que hace si no es un destino (o además de navegar). */
  ejecutar?: () => void;
  icono?: IconoDeComando;
  /** En lugar de ícono, una sigla en la placa (LB, LSM, LU). */
  sigla?: string;
};

/** Un comando tal como aparece en una sección; el mismo comando puede estar en Recientes y en Ir a. */
export type Opcion = { clave: string; comando: Comando };

export type Seccion = { grupo: IdGrupo; nombre: string; opciones: Opcion[] };

export type Contexto = {
  /** El usuario puede ver acciones de escritura (`puedeEscribir` de la sesión). */
  puedeEscribir: boolean;
  /** Los últimos destinos visitados, el más reciente primero. */
  recientes: readonly string[];
};

/** Cuántos recientes se recuerdan y se muestran. */
export const MAXIMO_DE_RECIENTES = 5;

/** Las palabras del detalle y de las palabras clave, normalizadas: ahí solo cuenta el comienzo de cada una. */
const iniciosDe = (c: Comando) => palabrasDe([c.detalle ?? "", ...(c.palabras ?? [])].join(" "));

/**
 * Qué tan bien coincide (menor es mejor): el título empieza con la consulta; una palabra del título o una palabra
 * clave empieza con ella; o solo la contiene. `null` si falta alguna palabra de la consulta. Cada palabra tiene que
 * estar dentro del título o al comienzo de una palabra del detalle o de las claves: «tra» encuentra «Tráfico» y no
 * cualquier módulo de «Administración».
 */
function puntaje(c: Comando, consulta: string): number | null {
  const palabras = palabrasDe(consulta);
  const titulo = normalizar(c.titulo);
  const inicios = iniciosDe(c);
  if (!palabras.every((p) => titulo.includes(p) || inicios.some((i) => i.startsWith(p)))) return null;
  const frase = palabras.join(" ");
  if (titulo.startsWith(frase)) return 0;
  const primera = palabras[0] ?? "";
  const iniciales = [...titulo.split(/\s+/), ...(c.palabras ?? []).map(normalizar)];
  return iniciales.some((p) => p.startsWith(primera)) ? 1 : 2;
}

/**
 * Las secciones del menú para una consulta. Sin consulta: Recientes (los destinos recordados que todavía existen) y
 * después todos los grupos. Con consulta: solo lo que contiene cada palabra (sin tildes ni mayúsculas), lo mejor
 * primero dentro de cada grupo. Las acciones de escritura no llegan a quien es de solo lectura. Las secciones vacías
 * no se devuelven: sin resultados, la lista queda vacía.
 */
export function buscarComandos(comandos: readonly Comando[], consulta: string, contexto: Contexto): Seccion[] {
  const visibles = comandos.filter((c) => contexto.puedeEscribir || !c.escritura);
  const sinConsulta = palabrasDe(consulta).length === 0;

  type Puntuado = { c: Comando; p: number };
  const porGrupo = (grupo: IdGrupo): Puntuado[] => {
    if (grupo === "recientes") {
      if (!sinConsulta) return [];
      return contexto.recientes
        .map((destino) => visibles.find((c) => c.grupo === "ir-a" && c.destino === destino))
        .filter((c): c is Comando => c !== undefined)
        .slice(0, MAXIMO_DE_RECIENTES)
        .map((c) => ({ c, p: 0 }));
    }
    const delGrupo = visibles.filter((c) => c.grupo === grupo);
    if (sinConsulta) return delGrupo.map((c) => ({ c, p: 0 }));
    return delGrupo
      .map((c) => ({ c, p: puntaje(c, consulta) }))
      .filter((x): x is Puntuado => x.p !== null)
      .sort((a, b) => a.p - b.p);
  };

  const secciones = GRUPOS.map(({ id, nombre }) => {
    const puntuados = porGrupo(id);
    return {
      mejor: puntuados[0]?.p ?? Number.POSITIVE_INFINITY,
      seccion: { grupo: id, nombre, opciones: puntuados.map(({ c }) => ({ clave: `${id}:${c.id}`, comando: c })) },
    };
  }).filter((s) => s.seccion.opciones.length > 0);
  // Con consulta, el grupo con la mejor coincidencia va primero: «tema» pone Acciones antes que «Sistema de diseño».
  return secciones.sort((a, b) => a.mejor - b.mejor).map((s) => s.seccion);
}

/** Las opciones en el orden en que se recorren con las flechas. */
export function opcionesEnOrden(secciones: readonly Seccion[]): Opcion[] {
  return secciones.flatMap((s) => s.opciones);
}

/** La clave a la que se mueve la opción activa con cada tecla. Las flechas no dan la vuelta, como en el selector. */
export function moverActivo(tecla: string, claves: readonly string[], activa: string | null): string | null {
  if (claves.length === 0) return null;
  const i = activa === null ? -1 : claves.indexOf(activa);
  const ultima = claves.length - 1;
  const indice: Record<string, number> = {
    ArrowDown: i < 0 ? 0 : Math.min(i + 1, ultima),
    ArrowUp: i < 0 ? ultima : Math.max(i - 1, 0),
    Home: 0,
    End: ultima,
  };
  return claves[indice[tecla] ?? i] ?? null;
}

/** «Sin resultados para «roca».», con lo buscado sin espacios de más. */
export function mensajeSinResultados(consulta: string): string {
  return `Sin resultados para «${consulta.trim()}».`;
}

/** Suma un destino a los recientes: va primero, no se repite y se recuerdan como mucho cinco. */
export function sumarReciente(recientes: readonly string[], destino: string): string[] {
  return [destino, ...recientes.filter((d) => d !== destino)].slice(0, MAXIMO_DE_RECIENTES);
}
