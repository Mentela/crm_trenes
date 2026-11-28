// Matriz de cumplimiento del técnico 9.2 y 9.3 (REQ-TRA-002). Contrato 5.2.1 inc. 7: el sistema de tráfico que se
// proponga tiene que cumplir el técnico art. 9; para decidirlo (y para mostrarle a la AC que el sistema comunicado
// cumple), cada inciso de los requisitos mínimos (9.2) y de los sistemas asociados obligatorios (9.3) se lista con los
// requisitos REQ que lo citan en su fuente y su estado. Se genera desde plan/requisitos (TRA.md y los demás), nunca a
// mano: `pnpm --filter @crm/trafico matriz`.

/** Un inciso del técnico 9.2 o 9.3, con un resumen de lo que pide. */
export type IncisoDelTecnico = { clave: string; articulo: string; inciso: number | null; texto: string };

const inciso = (articulo: string, numero: number | null, texto: string): IncisoDelTecnico => ({
  clave: numero === null ? articulo : `${articulo} inc. ${numero}`,
  articulo,
  inciso: numero,
  texto,
});

/** Técnico 9.2 (requisitos mínimos del sistema) y 9.3 (sistemas asociados obligatorios), inciso por inciso. */
export const INCISOS_DEL_TECNICO_9: readonly IncisoDelTecnico[] = [
  inciso("9.2.1", 1, "Estandarización de procesos de operación y logística"),
  inciso("9.2.1", 2, "Visualización consolidada de la operación y de la cadena logística"),
  inciso("9.2.1", 3, "Trazabilidad de cada circulación en la infraestructura concesionada"),
  inciso("9.2.1", 4, "Intercambio de datos entre operadores, incluso con procesos manuales de respaldo"),
  inciso("9.2.1", 5, "Base de datos unificada con las acciones de planeamiento y operación"),
  inciso("9.2.1", 6, "Indicadores de gestión y reportes"),
  inciso("9.2.2", null, "Disponible las 24 horas y procedimientos para operar si el sistema no está"),
  inciso("9.2.3", null, "Ciberseguridad, control de accesos, respaldo y recuperación ante desastres"),
  inciso("9.2.4", null, "Sistema actualizado, sin obsolescencia tecnológica"),
  inciso("9.2.5", null, "Registros electrónicos de autorizaciones, capacidad e incidencias durante todo el plazo"),
  inciso("9.2.6", null, "Entrega de datos, configuraciones y bases al terminar la concesión"),
  inciso("9.3.1", 1, "Integración con el ERP (mantenimiento y ventas)"),
  inciso("9.3.1", 2, "Integración con el sistema de boletines"),
  inciso("9.3.1", 3, "Integración con el sistema de control de tráfico en tiempo real"),
  inciso("9.3.2", null, "Especificaciones mínimas de interoperabilidad para los operadores"),
];

export type EstadoDeRequisito = "pendiente" | "en-curso" | "hecho" | "bloqueado";

export type Requisito = { id: string; titulo: string; fuente: string; estado: EstadoDeRequisito; archivo: string };

export type ReferenciaAlTecnico = { articulo: string; inciso: number | null };

/** `cubierto`: todos sus requisitos hechos; `en-curso`: alguno avanzado; `pendiente`: ninguno avanzado. */
export type EstadoDeInciso = "cubierto" | "en-curso" | "pendiente" | "sin-requisitos";

export type FilaDeLaMatriz = {
  inciso: IncisoDelTecnico;
  requisitos: { id: string; titulo: string; estado: EstadoDeRequisito; archivo: string }[];
  estado: EstadoDeInciso;
};

const ESTADOS: readonly EstadoDeRequisito[] = ["pendiente", "en-curso", "hecho", "bloqueado"];

/** Los requisitos de un archivo de plan/requisitos (`### REQ-XXX-NNN · Título`, con `- Fuente:` y `- Estado:`). */
export function requisitosDe(markdown: string, archivo = ""): Requisito[] {
  return markdown
    .split(/^### /m)
    .slice(1)
    .flatMap((bloque) => {
      const cabecera = /^(REQ-[A-Z]{2,4}-\d{3})\s*·\s*(.*)$/m.exec(bloque);
      if (!cabecera) return [];
      const estado = /^- Estado:\s*([a-zñ-]+)/im.exec(bloque)?.[1]?.toLowerCase() ?? "pendiente";
      return [
        {
          id: cabecera[1] as string,
          titulo: (cabecera[2] as string).trim(),
          fuente: /^- Fuente:\s*(.*)$/m.exec(bloque)?.[1]?.trim() ?? "",
          estado: (ESTADOS as readonly string[]).includes(estado) ? (estado as EstadoDeRequisito) : "pendiente",
          archivo,
        },
      ];
    });
}

/** Quita lo que está entre paréntesis (anidados también) y entre comillas: son glosas, no citas. */
function sinGlosas(texto: string): string {
  let resultado = texto.replace(/«[^»]*»/g, " ").replace(/"[^"]*"/g, " ");
  let anterior = "";
  while (anterior !== resultado) {
    anterior = resultado;
    resultado = resultado.replace(/\([^()]*\)/g, " ");
  }
  return resultado;
}

/** Palabras que unen citas del mismo documento («9.2.5 y 9.2.6», «inc. 1 e inc. 3», «20.1 a 20.4»). */
const CONECTORES = new Set(["e", "y", "a", "o"]);

/**
 * Las citas al pliego técnico de una fuente: los artículos (y sus incisos) que siguen a «técnico» hasta que la cita
 * cambia de documento (otra palabra, como «contrato» o «reglamento») o termina el segmento (`;`).
 */
export function referenciasAlTecnico(fuente: string): ReferenciaAlTecnico[] {
  const referencias: ReferenciaAlTecnico[] = [];
  for (const segmento of sinGlosas(fuente).split(";")) {
    let enTecnico = false;
    let articulo: string | null = null;
    for (const token of segmento.matchAll(/inc\.\s*(\d+)|arts?\.|(\d+(?:\.\d+)*)|(\p{L}+)/giu)) {
      const [, inc, numero, palabra] = token;
      if (palabra !== undefined) {
        if (/^t[ée]cnico$/i.test(palabra)) {
          enTecnico = true;
          articulo = null;
        } else if (!CONECTORES.has(palabra.toLowerCase())) {
          enTecnico = false;
        }
      } else if (!enTecnico) {
        // Una cita de otro documento.
      } else if (numero !== undefined) {
        articulo = numero;
        referencias.push({ articulo, inciso: null });
      } else if (inc !== undefined && articulo !== null) {
        const ultima = referencias.at(-1);
        // «9.2.1 inc. 1»: el inciso precisa la cita del artículo; «e inc. 3»: otro inciso del mismo artículo.
        if (ultima && ultima.articulo === articulo && ultima.inciso === null) ultima.inciso = Number(inc);
        else referencias.push({ articulo, inciso: Number(inc) });
      }
    }
  }
  return referencias;
}

/** Una cita cubre un inciso si nombra ese inciso, su artículo entero o un artículo que lo contiene («técnico 9.2»). */
function cubre(referencia: ReferenciaAlTecnico, inciso: IncisoDelTecnico): boolean {
  if (referencia.inciso !== null) {
    return referencia.articulo === inciso.articulo && referencia.inciso === inciso.inciso;
  }
  return referencia.articulo === inciso.articulo || inciso.articulo.startsWith(`${referencia.articulo}.`);
}

function estadoDe(estados: readonly EstadoDeRequisito[]): EstadoDeInciso {
  if (estados.length === 0) return "sin-requisitos";
  if (estados.every((e) => e === "hecho")) return "cubierto";
  if (estados.some((e) => e === "hecho" || e === "en-curso")) return "en-curso";
  return "pendiente";
}

/** Cada inciso del técnico 9.2 y 9.3, en orden, con los requisitos que lo citan en su fuente y su estado. */
export function matrizDeCumplimiento(requisitos: readonly Requisito[]): FilaDeLaMatriz[] {
  const citas = requisitos.map((r) => ({ requisito: r, referencias: referenciasAlTecnico(r.fuente) }));
  return INCISOS_DEL_TECNICO_9.map((inciso) => {
    const cubren = citas
      .filter(({ referencias }) => referencias.some((ref) => cubre(ref, inciso)))
      .map(({ requisito: { id, titulo, estado, archivo } }) => ({ id, titulo, estado, archivo }));
    return { inciso, requisitos: cubren, estado: estadoDe(cubren.map((r) => r.estado)) };
  });
}

/** La matriz como tabla de Markdown, para adjuntar a la decisión o a la comunicación a la AC. */
export function matrizEnMarkdown(matriz: readonly FilaDeLaMatriz[]): string {
  const filas = matriz.map(({ inciso, requisitos, estado }) => {
    const lista = requisitos.map((r) => `${r.id} (${r.estado})`).join(", ") || "—";
    return `| ${inciso.clave} | ${inciso.texto} | ${lista} | ${estado} |`;
  });
  return [
    "# Matriz de cumplimiento del técnico 9.2 y 9.3",
    "",
    "Generada desde plan/requisitos: cada inciso con los requisitos que lo citan en su fuente (REQ-TRA-002).",
    "",
    "| Inciso | Qué pide | Requisitos | Estado |",
    "| --- | --- | --- | --- |",
    ...filas,
    "",
  ].join("\n");
}
