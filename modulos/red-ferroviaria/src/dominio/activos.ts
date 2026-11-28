// Otros activos de la infraestructura ubicados por ramal y km (REQ-RED-019) y el tablero de la carga por clase de la
// taxonomía. Reglas puras, sin base.
//
// Técnico 26.1.1: el mantenimiento abarca toda la infraestructura (superestructura, subestructura y terraplenes, obras de
// arte, pasos a nivel y pasos elevados, señalamiento, telecomunicaciones y energía, drenajes e instalaciones de apoyo a
// la operación); 25.4.1.2.11 y 27.10.9: barreras automáticas en sincronismo con el señalamiento; anexo 7 de cada línea:
// ADV y barreras automáticas. Cada activo tiene que poder ubicarse en la red aunque el pliego no traiga su listado: se
// registra con su clase, ramal y km (puntual) o km desde y hasta (lineal), y opcionalmente vinculado a otro (la barrera
// a su PaN, el ADV a su patio). Las OdA y los PaN tienen su propio inventario (REQ-RED-017 y REQ-RED-013): en el
// tablero cuentan desde ahí y no se registran como activo genérico.
import { ErrorDeDominio } from "@crm/nucleo";
import { normalizarKm } from "./km.ts";
import { esFechaCivil, type FechaCivil } from "./vigencia.ts";

/** Técnico 26.1.1: las categorías de la infraestructura que abarca el mantenimiento. */
export const CATEGORIAS_DE_ACTIVO = [
  "superestructura",
  "subestructura-y-terraplenes",
  "obras-de-arte",
  "pasos-a-nivel-y-pasos-elevados",
  "senalamiento-telecomunicaciones-y-energia",
  "drenajes",
  "instalaciones-de-apoyo",
] as const;
export type CategoriaDeActivo = (typeof CATEGORIAS_DE_ACTIVO)[number];

/**
 * Las clases de activo de la taxonomía, con su categoría del técnico 26.1.1 y si el pliego trae su listado (anexo 1 de
 * cada línea: OdA y PaN). Las clases con inventario propio no se registran como activo genérico.
 */
export const TAXONOMIA_DE_ACTIVOS = {
  "aparato-de-via": { categoria: "superestructura", nombre: "Aparato de vía (ADV)", inventarioPropio: false },
  terraplen: { categoria: "subestructura-y-terraplenes", nombre: "Terraplén", inventarioPropio: false },
  "obra-de-arte": { categoria: "obras-de-arte", nombre: "Obra de arte", inventarioPropio: true },
  "paso-a-nivel": { categoria: "pasos-a-nivel-y-pasos-elevados", nombre: "Paso a nivel", inventarioPropio: true },
  "paso-elevado": { categoria: "pasos-a-nivel-y-pasos-elevados", nombre: "Paso elevado", inventarioPropio: false },
  "barrera-automatica": {
    categoria: "senalamiento-telecomunicaciones-y-energia",
    nombre: "Barrera automática",
    inventarioPropio: false,
  },
  senal: { categoria: "senalamiento-telecomunicaciones-y-energia", nombre: "Señal", inventarioPropio: false },
  enclavamiento: {
    categoria: "senalamiento-telecomunicaciones-y-energia",
    nombre: "Enclavamiento",
    inventarioPropio: false,
  },
  telecomunicaciones: {
    categoria: "senalamiento-telecomunicaciones-y-energia",
    nombre: "Instalación de telecomunicaciones",
    inventarioPropio: false,
  },
  energia: {
    categoria: "senalamiento-telecomunicaciones-y-energia",
    nombre: "Instalación de energía",
    inventarioPropio: false,
  },
  drenaje: { categoria: "drenajes", nombre: "Drenaje", inventarioPropio: false },
  "instalacion-de-apoyo": {
    categoria: "instalaciones-de-apoyo",
    nombre: "Instalación de apoyo a la operación",
    inventarioPropio: false,
  },
} as const satisfies Record<string, { categoria: CategoriaDeActivo; nombre: string; inventarioPropio: boolean }>;
export type ClaseDeActivo = keyof typeof TAXONOMIA_DE_ACTIVOS;
export const CLASES_DE_ACTIVO = Object.keys(TAXONOMIA_DE_ACTIVOS) as ClaseDeActivo[];

/** Las clases que se registran como activo genérico (sin inventario propio). */
export const CLASES_REGISTRABLES = CLASES_DE_ACTIVO.filter((c) => !TAXONOMIA_DE_ACTIVOS[c].inventarioPropio);

/** A qué se puede vincular un activo: otro activo, un PaN, una OdA o un punto de la red (el patio de un ADV). */
export const TIPOS_DE_VINCULO = ["activo", "paso-a-nivel", "obra-de-arte", "punto"] as const;
export type TipoDeVinculo = (typeof TIPOS_DE_VINCULO)[number];
export type Vinculo = { tipo: TipoDeVinculo; id: string };

/** Lo que pide el alta de un activo: `km` (puntual) o `kmDesde` y `kmHasta` (lineal), no los dos. */
export type DatosDeActivo = {
  clase: ClaseDeActivo;
  ramal: string;
  km?: number | string | null;
  kmDesde?: number | string | null;
  kmHasta?: number | string | null;
  descripcion: string;
  /** El documento o relevamiento que respalda el alta. */
  fuente: string;
  vinculo?: Vinculo | null;
  vigenteDesde: FechaCivil;
};

/** Ubicación de un activo: puntual (un km) o lineal (dos km, con `kmDesde` menor que `kmHasta`). */
export type UbicacionDelActivo = { tipo: "puntual"; km: number } | { tipo: "lineal"; kmDesde: number; kmHasta: number };

export type ActivoValidado = {
  clase: ClaseDeActivo;
  ramal: string;
  ubicacion: UbicacionDelActivo;
  descripcion: string;
  fuente: string;
  vinculo: Vinculo | null;
  vigenteDesde: FechaCivil;
};

type ErrorDeCampo = { campo: string; mensaje: string };

export const activoInvalido = (errores: ErrorDeCampo[]) =>
  new ErrorDeDominio({
    codigo: "activo-invalido",
    titulo: "El activo no se puede registrar",
    estado: 422,
    detalle: errores.map((e) => e.mensaje).join("; "),
    errores,
  });

const RE_CODIGO = /^[a-z0-9][a-z0-9-]*$/;
const RE_ID = /^\d{1,18}$/;
const texto = (valor: unknown) => (typeof valor === "string" ? valor.trim() : "");
const presente = (valor: unknown) => valor !== undefined && valor !== null && valor !== "";

/** Lee un km del alta y anota el error si no se puede. */
function leerKm(valor: unknown, campo: string, errores: ErrorDeCampo[]): number | null {
  try {
    return normalizarKm(valor as number | string, campo);
  } catch (error) {
    if (!(error instanceof ErrorDeDominio)) throw error;
    errores.push({ campo, mensaje: error.message });
    return null;
  }
}

/**
 * Valida el alta de un activo (REQ-RED-019): una clase registrable de la taxonomía del técnico 26.1.1, el ramal, la
 * ubicación puntual o lineal (no las dos), la descripción, la fuente, el vínculo opcional y la fecha desde la que rige.
 * Lanza `activo-invalido` (422) con todos los problemas juntos.
 */
export function validarActivo(entrada: DatosDeActivo): ActivoValidado {
  const e = (typeof entrada === "object" && entrada !== null ? entrada : {}) as Record<string, unknown>;
  const errores: ErrorDeCampo[] = [];
  const clase = e.clase as ClaseDeActivo;
  if (!CLASES_DE_ACTIVO.includes(clase)) {
    errores.push({ campo: "clase", mensaje: `La clase es una de ${CLASES_REGISTRABLES.join(", ")}` });
  } else if (TAXONOMIA_DE_ACTIVOS[clase].inventarioPropio) {
    errores.push({
      campo: "clase",
      mensaje: `La clase ${clase} tiene su propio inventario: se carga con su listado, no como activo`,
    });
  }
  if (typeof e.ramal !== "string" || !RE_CODIGO.test(e.ramal)) {
    errores.push({ campo: "ramal", mensaje: "El ramal va en minúsculas, dígitos y guiones" });
  }
  let ubicacion: UbicacionDelActivo | null = null;
  const puntual = presente(e.km);
  const lineal = presente(e.kmDesde) || presente(e.kmHasta);
  if (puntual === lineal) {
    errores.push({
      campo: "km",
      mensaje: "Indicá el km (activo puntual) o el km desde y hasta (activo lineal), no los dos",
    });
  } else if (puntual) {
    const km = leerKm(e.km, "km", errores);
    if (km !== null) ubicacion = { tipo: "puntual", km };
  } else {
    const desde = leerKm(e.kmDesde, "kmDesde", errores);
    const hasta = leerKm(e.kmHasta, "kmHasta", errores);
    if (desde !== null && hasta !== null) {
      if (desde === hasta) {
        errores.push({ campo: "kmHasta", mensaje: "Un activo lineal va de un km a otro distinto" });
      } else {
        ubicacion = { tipo: "lineal", kmDesde: Math.min(desde, hasta), kmHasta: Math.max(desde, hasta) };
      }
    }
  }
  const descripcion = texto(e.descripcion);
  if (descripcion === "") errores.push({ campo: "descripcion", mensaje: "Describí el activo" });
  const fuente = texto(e.fuente);
  if (fuente === "") errores.push({ campo: "fuente", mensaje: "Indicá la fuente que respalda el activo" });
  let vinculo: Vinculo | null = null;
  if (e.vinculo !== undefined && e.vinculo !== null) {
    const v = (typeof e.vinculo === "object" ? e.vinculo : {}) as Record<string, unknown>;
    if (!TIPOS_DE_VINCULO.includes(v.tipo as TipoDeVinculo) || typeof v.id !== "string" || !RE_ID.test(v.id)) {
      errores.push({
        campo: "vinculo",
        mensaje: `El vínculo es { tipo, id } con el tipo uno de ${TIPOS_DE_VINCULO.join(", ")} y el id del elemento`,
      });
    } else {
      vinculo = { tipo: v.tipo as TipoDeVinculo, id: v.id };
    }
  }
  if (!esFechaCivil(e.vigenteDesde)) {
    errores.push({ campo: "vigenteDesde", mensaje: "La fecha desde la que rige el activo va como AAAA-MM-DD" });
  }
  if (errores.length > 0) throw activoInvalido(errores);
  return {
    clase,
    ramal: e.ramal as string,
    ubicacion: ubicacion as UbicacionDelActivo,
    descripcion,
    fuente,
    vinculo,
    vigenteDesde: e.vigenteDesde as FechaCivil,
  };
}

/** Una fila del tablero de la carga: la clase, su categoría, si el pliego trae su listado y cuántos hay. */
export type FilaDelTablero = {
  clase: ClaseDeActivo;
  nombre: string;
  categoria: CategoriaDeActivo;
  conListado: boolean;
  cantidad: number;
  /** REQ-RED-019: la clase sin listado en el pliego y sin ningún elemento cargado. */
  pendienteDeRelevamiento: boolean;
};

/**
 * El tablero de la carga (REQ-RED-019): una fila por clase de la taxonomía, en el orden del técnico 26.1.1, con lo
 * cargado de cada una (cero si no hay nada). Una clase sin listado en el pliego y con cero elementos sale marcada
 * «pendiente de relevamiento».
 */
export function armarTablero(cantidades: Partial<Record<ClaseDeActivo, number>>): FilaDelTablero[] {
  return CATEGORIAS_DE_ACTIVO.flatMap((categoria) =>
    CLASES_DE_ACTIVO.filter((c) => TAXONOMIA_DE_ACTIVOS[c].categoria === categoria).map((clase) => {
      const { nombre, inventarioPropio } = TAXONOMIA_DE_ACTIVOS[clase];
      const cantidad = cantidades[clase] ?? 0;
      return {
        clase,
        nombre,
        categoria,
        conListado: inventarioPropio,
        cantidad,
        pendienteDeRelevamiento: !inventarioPropio && cantidad === 0,
      };
    }),
  );
}
