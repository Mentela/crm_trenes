// Peaje máximo de cada línea (REQ-PEA-001). PBCG 2.1.1.108 a 2.1.1.110 y 3.2.6.1 a 3.2.6.3; contrato 1.1.1.119, 13.1.2,
// 13.2.8, 13.2.9 y 13.3: es el que se ofertó y aprobó en el acto de adjudicación y solo cambia por la actualización
// anual, la suba única del 15 % al habilitarse las OO, una recomposición de la ecuación económico-financiera o, para un
// tramo, un incremento temporal o el aumento del ramal C-14. Cada cambio es un registro nuevo con vigencia, causa y
// acto: el historial no se edita ni se borra. Es el tope de todo peaje de cargas y la base de la UP (anexo IV 3).
//
// Los montos se manejan como texto decimal y, para calcular, como enteros de cienmilésimos de dólar: nunca como coma
// flotante (PBCG 10.4.1 inc. 1, sustituido por la circular 3, consulta 51: US$ por TKM con hasta 5 decimales).
import { ErrorDeDominio } from "@crm/nucleo";

export type ErrorDeCampo = { campo: string; mensaje: string };

/** PBCP de cada línea, art. 7.1 (piso) y 7.2 (tope) del peaje máximo ofertado, en US$ por TKM. */
export const LIMITES_DEL_PBCP: Readonly<Record<string, { piso: string; tope: string }>> = {
  belgrano: { piso: "0.00755", tope: "0.02163" },
  "san-martin": { piso: "0.00708", tope: "0.02034" },
  urquiza: { piso: "0.00821", tope: "0.02477" },
};

/** Causas de un valor del peaje máximo de toda la línea (contrato 13.2.8, 13.2.9 y 13.3; PBCG 3.2.6). */
export const CAUSAS_DE_LINEA = ["adjudicacion", "actualizacion_anual", "suba_oo", "recomposicion"] as const;
/** Causas de un valor de un tramo, con vigencia acotada (contrato 13.3.1 a 13.3.4 para el C-14). */
export const CAUSAS_DE_TRAMO = ["incremento_temporal_tramo", "ramal_c14"] as const;
export const CAUSAS = [...CAUSAS_DE_LINEA, ...CAUSAS_DE_TRAMO] as const;

export type CausaDeLinea = (typeof CAUSAS_DE_LINEA)[number];
export type CausaDeTramo = (typeof CAUSAS_DE_TRAMO)[number];
export type Causa = (typeof CAUSAS)[number];

export const esCausa = (valor: string): valor is Causa => (CAUSAS as readonly string[]).includes(valor);
export const esCausaDeTramo = (valor: string): valor is CausaDeTramo =>
  (CAUSAS_DE_TRAMO as readonly string[]).includes(valor);

/** Anexo IV 3: la Unidad de Penalización vale 100 veces el peaje máximo vigente. */
export const UP_POR_PEAJE_MAXIMO = 100;

/** Contrato 13.3.1: el aumento del ramal C-14 (Cerrillos–San Antonio de los Cobres) es solo de la línea Belgrano. */
const LINEA_DEL_C14 = "belgrano";

/** Tramo de un ramal, del km `kmDesde` inclusive al km `kmHasta` exclusive. */
export type Tramo = { ramal: string; kmDesde: number; kmHasta: number };

export type Acto = { descripcion: string; fecha: string };

/** Lo que se pide para registrar un valor del peaje máximo. */
export type DatosDeValor = {
  linea: string;
  causa: string;
  /** US$ por TKM, texto decimal con hasta 5 decimales. */
  valor: string;
  /** Solo en la recomposición: la parte del valor que sale de ella (contrato 13.2.9). */
  componenteRecomposicion?: string | null;
  acto: Acto;
  /** `AAAA-MM-DD`, inclusive. */
  vigenteDesde: string;
  /** `AAAA-MM-DD`, exclusive. Solo en un tramo: su incremento es temporal. */
  vigenteHasta?: string | null;
  tramo?: Tramo | null;
};

/** Un valor ya registrado, como lo usan las reglas de secuencia y de vigencia. */
export type ValorRegistrado = {
  id: string;
  linea: string;
  causa: Causa;
  valor: string;
  componenteRecomposicion: string | null;
  acto: Acto;
  vigenteDesde: string;
  vigenteHasta: string | null;
  tramo: Tramo | null;
};

const DECIMAL = /^(-?)(\d{1,10})(?:\.(\d{1,5}))?$/;
const CODIGO = /^[a-z0-9][a-z0-9-]*$/;
const FECHA = /^\d{4}-\d{2}-\d{2}$/;
const DECIMALES = 5;

/** Texto decimal con hasta 5 decimales → entero de cienmilésimos; `null` si no es un valor válido. */
export function aCienmilesimos(texto: string): number | null {
  const partes = typeof texto === "string" ? DECIMAL.exec(texto) : null;
  if (!partes) return null;
  const [, signo, entero, fraccion = ""] = partes;
  const valor = Number(entero) * 10 ** DECIMALES + Number(fraccion.padEnd(DECIMALES, "0"));
  return signo === "-" && valor !== 0 ? -valor : valor;
}

/** Entero de cienmilésimos → texto decimal con `decimales` decimales (5 por omisión). */
export function aTexto(cienmilesimos: number, decimales = DECIMALES): string {
  const absoluto = Math.abs(cienmilesimos);
  const entero = Math.floor(absoluto / 10 ** DECIMALES);
  const fraccion = String(absoluto % 10 ** DECIMALES)
    .padStart(DECIMALES, "0")
    .slice(0, decimales);
  return `${cienmilesimos < 0 ? "-" : ""}${entero}${decimales > 0 ? `.${fraccion}` : ""}`;
}

/** Anexo IV 3: UP = 100 × peaje máximo, en US$. Con 5 decimales de peaje, la UP tiene 3 exactos. */
export function upDe(peajeMaximo: string): string {
  const cienmilesimos = aCienmilesimos(peajeMaximo);
  if (cienmilesimos === null) throw new TypeError(`Peaje máximo inválido: ${peajeMaximo}`);
  return aTexto(cienmilesimos * UP_POR_PEAJE_MAXIMO, DECIMALES - 2);
}

export const fechaValida = (texto: unknown): texto is string =>
  typeof texto === "string" &&
  FECHA.test(texto) &&
  !Number.isNaN(Date.parse(`${texto}T00:00:00Z`)) &&
  new Date(`${texto}T00:00:00Z`).toISOString().slice(0, 10) === texto;

/** Km con resolución de 1 m (tres decimales), como lo guarda `plataforma/red`. */
const kmValido = (km: number) =>
  Number.isFinite(km) && km >= 0 && km < 1e6 && Math.abs(km * 1000 - Math.round(km * 1000)) < 1e-6;

function erroresDeTramo(tramo: Tramo, errores: ErrorDeCampo[]) {
  if (!CODIGO.test(tramo.ramal)) errores.push({ campo: "tramo.ramal", mensaje: "Código de ramal de la red" });
  if (!kmValido(tramo.kmDesde)) errores.push({ campo: "tramo.kmDesde", mensaje: "Km mayor o igual a 0, al metro" });
  if (!kmValido(tramo.kmHasta)) {
    errores.push({ campo: "tramo.kmHasta", mensaje: "Km mayor o igual a 0, al metro" });
  } else if (tramo.kmHasta <= tramo.kmDesde) {
    errores.push({ campo: "tramo.kmHasta", mensaje: "El tramo termina después de donde empieza" });
  }
}

/** Faltas de un valor en sí mismo, todas juntas; las que dependen del historial están en `erroresDeSecuencia`. */
export function erroresDeValor(datos: DatosDeValor): ErrorDeCampo[] {
  const errores: ErrorDeCampo[] = [];
  const limites = Object.hasOwn(LIMITES_DEL_PBCP, datos.linea) ? LIMITES_DEL_PBCP[datos.linea] : undefined;
  if (!limites) {
    errores.push({ campo: "linea", mensaje: "Línea de la concesión con peaje máximo en su PBCP (art. 7)" });
  }

  const causa = esCausa(datos.causa) ? datos.causa : null;
  if (!causa) {
    errores.push({ campo: "causa", mensaje: `Una de: ${CAUSAS.join(", ")}` });
  } else if (causa === "ramal_c14" && datos.linea !== LINEA_DEL_C14) {
    // Contrato 13.3.1: el aumento del C-14 es de la línea Belgrano.
    errores.push({
      campo: "causa",
      mensaje: "El aumento del ramal C-14 es solo de la línea Belgrano (contrato 13.3.1)",
    });
  }

  // Circular 3, consulta 51: US$ por TKM con hasta 5 decimales.
  const valor = aCienmilesimos(datos.valor);
  if (valor === null || valor <= 0) {
    errores.push({
      campo: "valor",
      mensaje: "US$ por TKM mayor que 0, con hasta 5 decimales (circular 3, consulta 51)",
    });
  } else if (causa === "adjudicacion" && limites) {
    // PBCP de la línea, art. 7.1 y 7.2: el peaje ofertado no puede quedar fuera del piso y el tope.
    const piso = aCienmilesimos(limites.piso) as number;
    const tope = aCienmilesimos(limites.tope) as number;
    if (valor < piso || valor > tope) {
      errores.push({
        campo: "valor",
        mensaje: `Entre ${limites.piso} y ${limites.tope} US$/TKM (PBCP ${datos.linea}, art. 7.1 y 7.2)`,
      });
    }
  }

  // Contrato 13.2.9: la recomposición discrimina su componente; ninguna otra causa lo lleva.
  const componente = datos.componenteRecomposicion ?? null;
  if (causa === "recomposicion") {
    const cienmilesimos = componente === null ? null : aCienmilesimos(componente);
    if (cienmilesimos === null || cienmilesimos === 0) {
      errores.push({
        campo: "componenteRecomposicion",
        mensaje: "La recomposición discrimina su componente en US$ por TKM, distinto de 0, con hasta 5 decimales",
      });
    }
  } else if (componente !== null) {
    errores.push({ campo: "componenteRecomposicion", mensaje: "Solo la recomposición lleva componente" });
  }

  if (typeof datos.acto?.descripcion !== "string" || datos.acto.descripcion.trim() === "") {
    errores.push({ campo: "acto.descripcion", mensaje: "El acto que aprueba el valor (tipo, número y organismo)" });
  }
  if (!fechaValida(datos.acto?.fecha)) errores.push({ campo: "acto.fecha", mensaje: "Fecha del acto como AAAA-MM-DD" });
  const desdeValida = fechaValida(datos.vigenteDesde);
  if (!desdeValida) errores.push({ campo: "vigenteDesde", mensaje: "Fecha desde la que rige como AAAA-MM-DD" });

  if (!causa) return errores;
  const tramo = datos.tramo ?? null;
  const hasta = datos.vigenteHasta ?? null;
  if (esCausaDeTramo(causa)) {
    // Contrato 13.3: el incremento de un tramo es temporal (el del C-14, por 5 años renovables).
    if (tramo) erroresDeTramo(tramo, errores);
    else errores.push({ campo: "tramo", mensaje: "El tramo (ramal y km) al que se aplica" });
    if (!fechaValida(hasta)) {
      errores.push({ campo: "vigenteHasta", mensaje: "Fin de la vigencia del incremento como AAAA-MM-DD" });
    } else if (desdeValida && hasta <= datos.vigenteDesde) {
      errores.push({ campo: "vigenteHasta", mensaje: "El fin de la vigencia es posterior a su inicio" });
    }
  } else {
    if (tramo) errores.push({ campo: "tramo", mensaje: "Un valor de toda la línea no lleva tramo" });
    if (hasta !== null) {
      errores.push({ campo: "vigenteHasta", mensaje: "Un valor de toda la línea rige hasta que lo reemplaza otro" });
    }
  }
  return errores;
}

/**
 * Faltas del valor frente al historial de su línea: el primero es el de la adjudicación y es único; cada valor de la
 * línea empieza a regir después del último (el historial no se reescribe hacia atrás); un tramo, después de la
 * adjudicación.
 */
export function erroresDeSecuencia(nuevo: DatosDeValor, historial: readonly ValorRegistrado[]): ErrorDeCampo[] {
  const adjudicacion = historial.find((v) => v.causa === "adjudicacion");
  if (nuevo.causa === "adjudicacion") {
    return adjudicacion
      ? [
          {
            campo: "causa",
            mensaje: `La adjudicación de ${nuevo.linea} ya está registrada: un valor nuevo lleva otra causa`,
          },
        ]
      : [];
  }
  if (!adjudicacion) {
    return [{ campo: "causa", mensaje: "El primer peaje máximo de la línea es el del acto de adjudicación" }];
  }
  if (esCausaDeTramo(nuevo.causa)) {
    return nuevo.vigenteDesde > adjudicacion.vigenteDesde
      ? []
      : [{ campo: "vigenteDesde", mensaje: `Posterior a la adjudicación (${adjudicacion.vigenteDesde})` }];
  }
  // Fechas AAAA-MM-DD: el orden de texto es el cronológico.
  const ultimo = historial
    .filter((v) => v.tramo === null)
    .map((v) => v.vigenteDesde)
    .sort()
    .at(-1) as string;
  return nuevo.vigenteDesde > ultimo
    ? []
    : [
        {
          campo: "vigenteDesde",
          mensaje: `Posterior al último valor de la línea (${ultimo}): el historial no se reescribe`,
        },
      ];
}

/** Lanza un 422 con todas las faltas juntas. */
export function exigirSinErrores(errores: readonly ErrorDeCampo[]): void {
  if (errores.length === 0) return;
  throw new ErrorDeDominio({
    codigo: "peaje-maximo-invalido",
    titulo: "El valor del peaje máximo no es válido",
    estado: 422,
    detalle: errores.map((e) => `${e.campo}: ${e.mensaje}`).join("; "),
    errores: [...errores],
  });
}

const cubreTramo = (tramo: Tramo, punto: { ramal: string; km: number }) =>
  tramo.ramal === punto.ramal && punto.km >= tramo.kmDesde && punto.km < tramo.kmHasta;

/**
 * El único peaje máximo que rige en una línea a una fecha y, si se da, en un punto de un tramo: el incremento del tramo
 * que cubre ese punto y esa fecha, si hay; si no, el último valor de la línea que empezó a regir hasta esa fecha.
 * La base no deja superponer dos incrementos del mismo tramo, así que hay a lo sumo uno.
 */
export function vigenteEn(
  historial: readonly ValorRegistrado[],
  consulta: { fecha: string; tramo?: { ramal: string; km: number } | undefined },
): ValorRegistrado | null {
  const { fecha, tramo } = consulta;
  if (tramo) {
    const deTramo = historial.find(
      (v) =>
        v.tramo !== null &&
        cubreTramo(v.tramo, tramo) &&
        v.vigenteDesde <= fecha &&
        (v.vigenteHasta === null || fecha < v.vigenteHasta),
    );
    if (deTramo) return deTramo;
  }
  let vigente: ValorRegistrado | null = null;
  for (const v of historial) {
    if (v.tramo === null && v.vigenteDesde <= fecha && (!vigente || v.vigenteDesde > vigente.vigenteDesde)) vigente = v;
  }
  return vigente;
}
