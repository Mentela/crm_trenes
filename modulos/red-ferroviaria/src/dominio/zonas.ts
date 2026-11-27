// Zonas de vía para el registro de inspecciones (REQ-RED-021). Reglas puras, sin base.
//
// Anexo IV 5.3.1: el concesionario lleva un registro de inspecciones de vía por zona (3.000 UP por mes si no existe y
// 2.000 UP por mes si es deficiente). El pliego no define la zona: se toma como zona por defecto la división de cada
// línea (PBCP San Martín anexo 1, p. 21–22, y PBCP Urquiza, divisiones; técnico anexo III) («Interpretación: validar con
// el asesor»). Una zona tiene límites por ramal y km; cada km de la red operativa pertenece a exactamente una zona
// vigente: dos zonas no comparten km a la vez (lo controlan el dominio y la base) y los km operativos sin zona se
// listan e impiden cerrar la carga. Cambiar los límites deja la versión anterior con su baja (REQ-RED-033).
import { ErrorDeDominio } from "@crm/nucleo";
import { enMetros, extremosEnMetros, normalizarKm } from "./km.ts";
import { formatearKm } from "./listadoDeRamales.ts";
import { type ErrorDeCampo, esFechaCivil, type FechaCivil, rigeEn } from "./vigencia.ts";

/** Un límite de una zona como lo pide el alta: el ramal y sus km (pueden ser descendentes). */
export type DatosDeLimiteDeZona = { ramal: string; kmDesde: number | string; kmHasta: number | string };

/** Un límite validado: km a la milésima. */
export type LimiteValidado = { ramal: string; kmDesde: number; kmHasta: number };

/** Lo que pide el alta de una zona: la línea, un código y un nombre (la división), la fuente y sus límites. */
export type DatosDeZona = {
  linea: string;
  /** Identificador estable dentro de la línea, en minúsculas y guiones (`division-31`). */
  codigo: string;
  nombre: string;
  fuente: string;
  limites: readonly DatosDeLimiteDeZona[];
  vigenteDesde: FechaCivil;
};

export type ZonaValidada = Omit<DatosDeZona, "limites"> & { limites: LimiteValidado[] };

/** Lo que miran la superposición y la consulta por km. */
export type ExtensionDeLimite = {
  ramal: string;
  kmDesde: number;
  kmHasta: number;
  vigenteDesde: FechaCivil;
  vigenteHasta: FechaCivil | null;
};

/** Km operativos sin zona en un tramo. */
export type HuecoDeZona = { tramoId: string; ramal: string; kmDesde: number; kmHasta: number; longitud: number };

/** Los km operativos sin zona de una línea, con su total. */
export type KmSinZonaPorLinea = { linea: string; km: number; huecos: HuecoDeZona[] };

export const zonaInvalida = (errores: ErrorDeCampo[]) =>
  new ErrorDeDominio({
    codigo: "zona-invalida",
    titulo: "La zona no se puede registrar",
    estado: 422,
    detalle: errores.map((e) => e.mensaje).join("; "),
    errores,
  });

/** REQ-RED-021: un km pertenece a una sola zona vigente. */
export const zonaSuperpuesta = (detalle: string) =>
  new ErrorDeDominio({
    codigo: "zona-superpuesta",
    titulo: "Los límites se superponen con otra zona vigente",
    estado: 409,
    detalle,
  });

/** REQ-RED-021: la carga de las zonas de una línea no se cierra con km operativos sin zona; el error trae el listado. */
export function zonasIncompletas(sinZona: KmSinZonaPorLinea, fecha: FechaCivil) {
  return new ErrorDeDominio({
    codigo: "zonas-incompletas",
    titulo: "Hay km operativos sin zona",
    estado: 422,
    detalle:
      `La línea ${sinZona.linea} tiene ${formatearKm(sinZona.km)} km operativos sin zona el ${fecha}: cada km de la ` +
      "red operativa pertenece a una zona (anexo IV 5.3.1)",
    errores: sinZona.huecos.map((h) => ({
      campo: h.ramal,
      mensaje: `km ${formatearKm(h.kmDesde)} a ${formatearKm(h.kmHasta)} sin zona`,
    })),
  });
}

const RE_CODIGO = /^[a-z0-9][a-z0-9-]*$/;

const texto = (valor: unknown) => (typeof valor === "string" ? valor.trim() : "");

function km(valor: unknown, campo: string, errores: ErrorDeCampo[]): number | undefined {
  try {
    return normalizarKm(valor as number | string, campo);
  } catch (error) {
    if (!(error instanceof ErrorDeDominio)) throw error;
    errores.push({ campo, mensaje: error.message });
    return undefined;
  }
}

const seCruzanLosKm = (
  a: Pick<LimiteValidado, "kmDesde" | "kmHasta">,
  b: Pick<LimiteValidado, "kmDesde" | "kmHasta">,
) => {
  const [desdeA, hastaA] = extremosEnMetros(a);
  const [desdeB, hastaB] = extremosEnMetros(b);
  return Math.max(desdeA, desdeB) < Math.min(hastaA, hastaB);
};

function leerLimites(entrada: unknown, errores: ErrorDeCampo[]): LimiteValidado[] {
  if (!Array.isArray(entrada) || entrada.length === 0) {
    errores.push({ campo: "limites", mensaje: "La zona tiene al menos un límite (ramal, km desde y km hasta)" });
    return [];
  }
  const validos: LimiteValidado[] = [];
  entrada.forEach((crudo, i) => {
    const l = (typeof crudo === "object" && crudo !== null ? crudo : {}) as Record<string, unknown>;
    const campo = `limites[${i}]`;
    const antes = errores.length;
    if (typeof l.ramal !== "string" || !RE_CODIGO.test(l.ramal)) {
      errores.push({ campo: `${campo}.ramal`, mensaje: "El ramal va en minúsculas, dígitos y guiones" });
    }
    const kmDesde = km(l.kmDesde, `${campo}.kmDesde`, errores);
    const kmHasta = km(l.kmHasta, `${campo}.kmHasta`, errores);
    if (kmDesde !== undefined && kmHasta !== undefined && enMetros(kmDesde) === enMetros(kmHasta)) {
      errores.push({
        campo: `${campo}.kmHasta`,
        mensaje: "El límite tiene que tener largo: km desde y km hasta no pueden coincidir",
      });
    }
    if (errores.length > antes) return;
    const limite = { ramal: l.ramal as string, kmDesde: kmDesde as number, kmHasta: kmHasta as number };
    // Dentro de la misma zona, dos límites no comparten km: serían el mismo km dos veces.
    const otro = validos.findIndex((v) => v.ramal === limite.ramal && seCruzanLosKm(v, limite));
    if (otro >= 0) {
      errores.push({
        campo,
        mensaje: `El límite ${i} se superpone con otro límite de la misma zona en el ramal ${limite.ramal}`,
      });
      return;
    }
    validos.push(limite);
  });
  return validos;
}

/** Valida los límites de una zona. Lanza `zona-invalida` (422) con todos los problemas juntos. */
export function validarLimitesDeZona(limites: readonly DatosDeLimiteDeZona[]): LimiteValidado[] {
  const errores: ErrorDeCampo[] = [];
  const validos = leerLimites(limites, errores);
  if (errores.length > 0) throw zonaInvalida(errores);
  return validos;
}

/** Valida el alta de una zona. Lanza `zona-invalida` (422) con todos los problemas juntos. */
export function validarZona(entrada: DatosDeZona): ZonaValidada {
  const e = (typeof entrada === "object" && entrada !== null ? entrada : {}) as Record<string, unknown>;
  const errores: ErrorDeCampo[] = [];
  if (typeof e.linea !== "string" || !RE_CODIGO.test(e.linea)) {
    errores.push({ campo: "linea", mensaje: "La línea va con su código (belgrano, san-martin, urquiza)" });
  }
  if (typeof e.codigo !== "string" || !RE_CODIGO.test(e.codigo)) {
    errores.push({
      campo: "codigo",
      mensaje: "El código de la zona va en minúsculas, dígitos y guiones (division-31)",
    });
  }
  const nombre = texto(e.nombre);
  if (nombre === "") errores.push({ campo: "nombre", mensaje: "Indicá el nombre de la zona (la división)" });
  const fuente = texto(e.fuente);
  if (fuente === "") errores.push({ campo: "fuente", mensaje: "Indicá la fuente de la zona" });
  const limites = leerLimites(e.limites, errores);
  if (!esFechaCivil(e.vigenteDesde)) {
    errores.push({ campo: "vigenteDesde", mensaje: "La fecha desde la que rige la zona va como AAAA-MM-DD" });
  }
  if (errores.length > 0) throw zonaInvalida(errores);
  return {
    linea: e.linea as string,
    codigo: e.codigo as string,
    nombre,
    fuente,
    limites,
    vigenteDesde: e.vigenteDesde as FechaCivil,
  };
}

/** Dos límites del mismo ramal se superponen si comparten km (más que un extremo) y rigen a la vez algún día. */
export function seSuperponenLimites(a: ExtensionDeLimite, b: ExtensionDeLimite): boolean {
  if (a.ramal !== b.ramal) return false;
  const rigenALaVez =
    (b.vigenteHasta === null || a.vigenteDesde < b.vigenteHasta) &&
    (a.vigenteHasta === null || b.vigenteDesde < a.vigenteHasta);
  return seCruzanLosKm(a, b) && rigenALaVez;
}

/** El primer límite de `existentes` que se superpone con `nuevo`, si hay. */
export function buscarLimiteSuperpuesto<L extends ExtensionDeLimite>(
  existentes: readonly L[],
  nuevo: ExtensionDeLimite,
): L | undefined {
  return existentes.find((l) => seSuperponenLimites(l, nuevo));
}

/**
 * El límite de zona que rige en `fecha` para el km del ramal (REQ-RED-021). Cada límite abarca sus km de menor a mayor
 * con el menor incluido y el mayor excluido, así el km que comparten dos zonas contiguas cae en exactamente una (la que
 * empieza ahí); el mayor de un límite sin otro a continuación también es suyo.
 */
export function zonaEn<L extends ExtensionDeLimite>(
  limites: readonly L[],
  ubicacion: { ramal: string; km: number; fecha: FechaCivil },
): L | undefined {
  const metros = enMetros(ubicacion.km);
  const vigentes = limites.filter((l) => l.ramal === ubicacion.ramal && rigeEn(l, ubicacion.fecha));
  const queEmpieza = vigentes.find((l) => {
    const [desde, hasta] = extremosEnMetros(l);
    return desde <= metros && metros < hasta;
  });
  return queEmpieza ?? vigentes.find((l) => extremosEnMetros(l)[1] === metros);
}

type TramoOperativo = ExtensionDeLimite & { tramoId: string; linea: string };

/**
 * REQ-RED-021: por línea, los km de los tramos operativos que rigen en `fecha` sin límite de zona vigente, con su
 * total. Recibe solo los tramos operativos. Sale una entrada por línea con tramos, aunque no tenga huecos (km 0).
 */
export function kmOperativosSinZona(
  tramos: readonly TramoOperativo[],
  limites: readonly ExtensionDeLimite[],
  fecha: FechaCivil,
): KmSinZonaPorLinea[] {
  const vigentes = tramos.filter((t) => rigeEn(t, fecha));
  const lineas = [...new Set(vigentes.map((t) => t.linea))].sort();
  return lineas.map((linea) => {
    const huecos: HuecoDeZona[] = [];
    for (const tramo of vigentes.filter((t) => t.linea === linea)) {
      const cubiertos = limites
        .filter((l) => l.ramal === tramo.ramal && rigeEn(l, fecha))
        .map((l) => extremosEnMetros(l))
        .sort((a, b) => a[0] - b[0]);
      let [cursor, fin] = extremosEnMetros(tramo);
      const agregar = (desde: number, hasta: number) =>
        huecos.push({
          tramoId: tramo.tramoId,
          ramal: tramo.ramal,
          kmDesde: desde / 1000,
          kmHasta: hasta / 1000,
          longitud: (hasta - desde) / 1000,
        });
      for (const [desde, hasta] of cubiertos) {
        if (hasta <= cursor) continue;
        if (desde >= fin) break;
        if (desde > cursor) agregar(cursor, desde);
        cursor = Math.max(cursor, hasta);
        if (cursor >= fin) break;
      }
      if (cursor < fin) agregar(cursor, fin);
    }
    huecos.sort((a, b) => a.ramal.localeCompare(b.ramal) || a.kmDesde - b.kmDesde);
    const metros = huecos.reduce((suma, h) => suma + enMetros(h.longitud), 0);
    return { linea, km: metros / 1000, huecos };
  });
}
