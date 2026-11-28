// Reglas de la clasificación del suceso (REQ-SUC-002): clase, tipo cerrado, subtipo, gravedad y destino del registro.
// Técnico 2.1.1.1 (siete tipos de accidente) y 2.1.1.9 (incidencia operacional); SO-001 III.1 a III.3. Sin
// dependencias de Node: las usan la API (`clasificacion.ts`, que lanza el 422) y la pantalla del aviso nuevo, que
// dice lo mismo antes de enviar.
import {
  categoria as buscarCategoria,
  gravedad as buscarGravedad,
  subtipo as buscarSubtipo,
  type Categoria,
  type Clase,
  conVictimas,
  esNoConformidad,
  esTipoDeAccidente,
  type Gravedad,
  type NoConformidad,
  type Victimas,
} from "./catalogos.ts";

export type EntradaDeClasificacion = {
  clase: Clase;
  categoria?: string | null;
  subtipo?: string | null;
  gravedad: string;
  victimas: Victimas;
  /** Lo marcó quien registra (por ejemplo, un tercero en la vía aunque el subtipo no lo diga). */
  conTerceros?: boolean;
  noConformidad?: NoConformidad | null;
};

/**
 * Dónde queda el registro: accidentes e incidencias van al registro semestral (REQ-SUC-014); una no conformidad o
 * deficiencia de seguridad no es una incidencia (técnico 2.1.1.9) y va al SGSO como evento.
 */
export type Registro = "accidentes" | "incidencias" | "sgso";

export type Clasificacion = {
  clase: Clase;
  categoria: Categoria;
  subtipo: string | null;
  gravedad: Gravedad;
  registro: Registro;
  noConformidad: NoConformidad | null;
  conTerceros: boolean;
  victimas: Victimas;
};

export type ErrorDeCampo = { campo: string; mensaje: string };

function erroresDeVictimas(victimas: Victimas): ErrorDeCampo[] {
  return (["fatales", "heridosGraves", "heridosLeves"] as const)
    .filter((k) => !Number.isInteger(victimas[k]) || victimas[k] < 0)
    .map((k) => ({ campo: `victimas.${k}`, mensaje: "Es una cantidad de personas: un entero desde cero" }));
}

/** La categoría que corresponde, o el error de campo. Sin categoría, un incidente es una incidencia operacional. */
function resolverCategoria(entrada: EntradaDeClasificacion): Categoria | ErrorDeCampo {
  if (entrada.clase === "accidente") {
    if (esTipoDeAccidente(entrada.categoria)) return entrada.categoria;
    // Técnico 2.1.1.1: el accidente ferroviario es uno de los siete tipos, sin un octavo «sin clasificar».
    return {
      campo: "categoria",
      mensaje:
        "Un accidente se clasifica en uno de los siete tipos del técnico 2.1.1.1: colisiones y choques, semicolisiones, descarrilamientos, eventos suicidas, incendios y derrames, daños humanos u otros",
    };
  }
  if (entrada.categoria === undefined || entrada.categoria === null || entrada.categoria === "incidencia") {
    return "incidencia";
  }
  return { campo: "categoria", mensaje: "Un incidente es una incidencia operacional (técnico 2.1.1.9)" };
}

/**
 * Revisa la clasificación: todos los problemas juntos o, si no hay ninguno, la clasificación con el registro al que va.
 */
export function revisarClasificacion(
  entrada: EntradaDeClasificacion,
): { errores: ErrorDeCampo[]; clasificacion: null } | { errores: []; clasificacion: Clasificacion } {
  const errores: ErrorDeCampo[] = [];
  const clase = entrada.clase;
  if (clase !== "accidente" && clase !== "incidente") {
    errores.push({ campo: "clase", mensaje: "La clase es accidente o incidente (técnico 2.1.1.1 y 2.1.1.9)" });
  }

  const categoria = resolverCategoria(entrada);
  if (typeof categoria !== "string") errores.push(categoria);
  const subtipoId = entrada.subtipo || null;
  if (typeof categoria === "string" && subtipoId && !buscarSubtipo(categoria, subtipoId)) {
    errores.push({
      campo: "subtipo",
      mensaje: `El subtipo "${subtipoId}" no es de ${buscarCategoria(categoria)?.nombre ?? categoria}`,
    });
  }

  errores.push(...erroresDeVictimas(entrada.victimas));
  const gravedad = buscarGravedad(entrada.gravedad);
  if (!gravedad) {
    errores.push({ campo: "gravedad", mensaje: "La gravedad es una de la escala de SO-001 III.1.3 y III.2" });
  } else if (gravedad.clase !== clase && (clase === "accidente" || clase === "incidente")) {
    errores.push({ campo: "gravedad", mensaje: `«${gravedad.nombre}» no es una gravedad de ${clase}` });
  } else if (clase === "accidente" && entrada.victimas.fatales > 0 && gravedad.id !== "accidente_grave") {
    // SO-001 III.1.3: accidente grave = una o más víctimas fatales.
    errores.push({ campo: "gravedad", mensaje: "Un accidente con víctimas fatales es un accidente grave" });
  }

  // Técnico 2.1.1.9: la incidencia operacional no tiene consecuencia material ni personal.
  if (clase === "incidente" && conVictimas(entrada.victimas) && erroresDeVictimas(entrada.victimas).length === 0) {
    errores.push({
      campo: "victimas",
      mensaje: "Una incidencia no tiene consecuencias personales: con víctimas o heridos es un accidente",
    });
  }

  const marca = entrada.noConformidad ?? null;
  if (marca !== null && !esNoConformidad(marca)) {
    errores.push({ campo: "noConformidad", mensaje: "Es una no conformidad o una deficiencia de seguridad" });
  } else if (marca !== null && clase === "accidente") {
    // SO-001 III.2: el «no conforme» es un riesgo latente; un accidente ya tuvo consecuencias.
    errores.push({ campo: "noConformidad", mensaje: "Un accidente no es una no conformidad ni una deficiencia" });
  }

  if (errores.length || typeof categoria !== "string" || !gravedad) return { errores, clasificacion: null };

  const registro: Registro = marca ? "sgso" : clase === "accidente" ? "accidentes" : "incidencias";
  const clasificacion: Clasificacion = {
    clase,
    categoria,
    subtipo: subtipoId,
    gravedad: gravedad.id,
    registro,
    noConformidad: marca,
    conTerceros: Boolean(entrada.conTerceros) || Boolean(buscarSubtipo(categoria, subtipoId)?.conTerceros),
    victimas: entrada.victimas,
  };
  return { errores: [], clasificacion };
}

/** La gravedad que sugiere la escala de SO-001 III.1.3 y III.2 con las víctimas cargadas; la decide quien registra. */
export function gravedadSugerida(clase: Clase, victimas: Victimas): Gravedad {
  if (clase === "incidente") return "incidente";
  return victimas.fatales > 0 ? "accidente_grave" : "accidente_leve";
}
