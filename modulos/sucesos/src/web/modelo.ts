// Lógica pura de la pantalla del aviso nuevo (REQ-SUC-001 y REQ-SUC-002): el formulario del aviso inicial con los
// once datos de SO-PE-001 V.1.1.1, la ubicación por ramal y km y la clasificación (técnico 2.1.1.1 y 2.1.1.9; SO-001
// III.1 a III.3). Usa las mismas reglas del dominio que aplica la API (`erroresDelAlta`, `revisarClasificacion`,
// `datosFaltantes`), para decir lo que falta antes de enviar; la API las vuelve a aplicar siempre. Solo importa reglas
// sin dependencias de Node (`onceDatos.ts`, `reglasDeClasificacion.ts`): este código corre en el navegador.
import { CATEGORIAS, type Clase, GRAVEDADES } from "../dominio/catalogos.ts";
import {
  DATOS_MINIMOS,
  type DatoFaltante,
  type DatoMinimoId,
  type DatosDelAviso,
  datosFaltantes,
  type ErrorDeCampo,
  erroresDelAlta,
  type NoAplica,
} from "../dominio/onceDatos.ts";
import { revisarClasificacion } from "../dominio/reglasDeClasificacion.ts";

/** Dónde atiende la API los sucesos (`apps/api` monta el módulo bajo `/sucesos`; la web lo pide bajo `/api`). */
export const RUTA_DE_SUCESOS = "/api/sucesos";

/** Respuesta de sí o no de un dato (6 y 10); vacío mientras no se contestó. */
export type SiNo = "" | "si" | "no";

/**
 * Lo que se escribe en la pantalla, tal cual (texto). Las horas van como `AAAA-MM-DDTHH:mm` en hora oficial argentina
 * (el valor de un `datetime-local`); el km y los metros, con coma o punto decimal.
 */
export type Formulario = {
  linea: string;
  ramal: string;
  km: string;
  horaSuceso: string;
  horaConocimiento: string;
  clase: "" | Clase;
  categoria: string;
  subtipo: string;
  gravedad: string;
  interrumpe: boolean;
  fatales: string;
  heridosGraves: string;
  heridosLeves: string;
  incendio: boolean;
  derrame: boolean;
  danoAmbiental: boolean;
  tren: string;
  locomotora: string;
  conductor: string;
  jefeTren: string;
  origen: string;
  destino: string;
  afectaViaPrincipal: SiNo;
  magnitud: string;
  danosViaM: string;
  clima: string;
  accesoVehicular: SiNo;
  otrosDatos: string;
  /** Los datos marcados «no aplica», con el fundamento escrito (puede estar vacío mientras se escribe). */
  noAplica: Partial<Record<DatoMinimoId, string>>;
};

/** Faltas por campo del formulario, con el mensaje que dice cómo corregirlo. */
export type Faltas = Partial<Record<string, string>>;

/** Argentina es UTC−3 todo el año, sin horario de verano: la hora oficial de la concesión. */
const DESFASE_OFICIAL_MS = 3 * 60 * 60 * 1000;
const ZONA_OFICIAL = "-03:00";
const HORA_LOCAL = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/;

/** Un instante como lo muestra un `datetime-local` en hora oficial: `AAAA-MM-DDTHH:mm`. */
export function horaLocalOficial(instante: Date): string {
  return new Date(instante.getTime() - DESFASE_OFICIAL_MS).toISOString().slice(0, 16);
}

/** El valor de un `datetime-local` en hora oficial como ISO 8601 con zona; `null` si está vacío o mal escrito. */
export function instanteOficial(local: string): string | null {
  return HORA_LOCAL.test(local) ? `${local}:00${ZONA_OFICIAL}` : null;
}

/** «dd/mm/aaaa hh:mm» de un `datetime-local` en hora oficial. */
export function horaLegible(local: string): string {
  if (!HORA_LOCAL.test(local)) return "";
  const [fecha = "", hora = ""] = local.split("T");
  const [anio, mes, dia] = fecha.split("-");
  return `${dia}/${mes}/${anio} ${hora}`;
}

/** Número escrito en el teléfono: con coma o punto decimal. `NaN` si no es un número. */
export function leerNumero(texto: string): number {
  const limpio = texto.trim().replace(",", ".");
  return limpio === "" ? Number.NaN : Number(limpio);
}

/** Cantidad de personas: vacío es cero; `NaN` si no es un entero desde cero. */
function leerCantidad(texto: string): number {
  if (texto.trim() === "") return 0;
  const n = Number(texto.trim());
  return Number.isInteger(n) && n >= 0 ? n : Number.NaN;
}

/** Km con coma decimal y resolución de 1 m: «12,400» (técnico 25.3.7.10). */
export const formatearKm = (km: number) => km.toFixed(3).replace(".", ",");

/** El formulario vacío, con la hora de conocimiento en la hora oficial de ahora y la ubicación de la vista. */
export function formularioInicial({
  ahora,
  linea = "",
  ramal = "",
}: {
  ahora: Date;
  linea?: string;
  ramal?: string;
}): Formulario {
  return {
    linea,
    ramal,
    km: "",
    horaSuceso: "",
    horaConocimiento: horaLocalOficial(ahora),
    clase: "",
    categoria: "",
    subtipo: "",
    gravedad: "",
    interrumpe: false,
    fatales: "",
    heridosGraves: "",
    heridosLeves: "",
    incendio: false,
    derrame: false,
    danoAmbiental: false,
    tren: "",
    locomotora: "",
    conductor: "",
    jefeTren: "",
    origen: "",
    destino: "",
    afectaViaPrincipal: "",
    magnitud: "",
    danosViaM: "",
    clima: "",
    accesoVehicular: "",
    otrosDatos: "",
    noAplica: {},
  };
}

const textoONulo = (v: string) => (v.trim() === "" ? null : v.trim());
const siNo = (v: SiNo) => (v === "" ? null : v === "si");
const numeroONulo = (v: string) => {
  const n = leerNumero(v);
  return Number.isFinite(n) ? n : null;
};

/** Las marcas «no aplica» como las recibe la API: una por dato marcado, en el orden de los once. */
export function noAplicaDe(f: Formulario): NoAplica[] {
  return DATOS_MINIMOS.filter((d) => d.admiteNoAplica && f.noAplica[d.id] !== undefined).map((d) => ({
    dato: d.id,
    fundamento: (f.noAplica[d.id] ?? "").trim(),
  }));
}

/** Los once datos del formulario, como los evalúa el dominio. */
function datosDelAvisoDe(f: Formulario): DatosDelAviso {
  return {
    horaSuceso: instanteOficial(f.horaSuceso),
    horaConocimiento: instanteOficial(f.horaConocimiento),
    tren: f.tren,
    locomotora: f.locomotora,
    conductor: f.conductor,
    jefeTren: f.jefeTren,
    origen: f.origen,
    destino: f.destino,
    ramal: f.ramal,
    km: numeroONulo(f.km),
    afectaViaPrincipal: siNo(f.afectaViaPrincipal),
    magnitud: f.magnitud.trim() === "" ? null : { vagones: [], detalle: f.magnitud.trim() },
    danosViaM: numeroONulo(f.danosViaM),
    clima: f.clima,
    accesoVehicular: siNo(f.accesoVehicular),
    otrosDatos: f.otrosDatos,
  };
}

/** SO-PE-001 V.1.1.1: los datos de los once que faltan y no tienen «no aplica» con fundamento. */
export function faltantesDelAviso(f: Formulario): DatoFaltante[] {
  return datosFaltantes(datosDelAvisoDe(f), noAplicaDe(f));
}

export type EstadoDelDato = "completo" | "no-aplica" | "falta";

/** Cada uno de los once con su estado, en orden, para la lista de la pantalla. */
export function estadoDeLosOnce(
  f: Formulario,
): { n: number; id: DatoMinimoId; nombre: string; estado: EstadoDelDato }[] {
  const datos = datosDelAvisoDe(f);
  const justificados = new Set(
    noAplicaDe(f)
      .filter((m) => m.fundamento !== "")
      .map((m) => m.dato),
  );
  return DATOS_MINIMOS.map((d) => ({
    n: d.n,
    id: d.id,
    nombre: d.nombre,
    estado: d.completo(datos) ? "completo" : justificados.has(d.id) ? "no-aplica" : "falta",
  }));
}

/** El primer campo de cada dato de los once: adonde va el foco y el enlace de la lista. */
export const CAMPO_DEL_DATO: Record<DatoMinimoId, string> = {
  fecha_hora: "horaSuceso",
  tren: "tren",
  conductor: "conductor",
  origen_destino: "origen",
  lugar: "ramal",
  via_principal: "afectaViaPrincipal",
  magnitud: "magnitud",
  danos_via: "danosViaM",
  clima: "clima",
  acceso_vehicular: "accesoVehicular",
  otros_datos: "otrosDatos",
};

/** El campo del fundamento de un «no aplica». */
export const campoDeFundamento = (dato: DatoMinimoId) => `fundamento-${dato}`;

/** Orden en que se recorren los campos: el foco va al primero con una falta. */
export const ORDEN_DE_CAMPOS: readonly string[] = [
  "linea",
  "ramal",
  "km",
  "horaSuceso",
  "horaConocimiento",
  "clase",
  "categoria",
  "subtipo",
  "fatales",
  "heridosGraves",
  "heridosLeves",
  "gravedad",
  "interrumpe",
  "incendio",
  "derrame",
  "danoAmbiental",
  ...DATOS_MINIMOS.flatMap((d) => {
    const propios: Record<DatoMinimoId, string[]> = {
      fecha_hora: [],
      lugar: [],
      tren: ["tren", "locomotora"],
      conductor: ["conductor", "jefeTren"],
      origen_destino: ["origen", "destino"],
      via_principal: ["afectaViaPrincipal"],
      magnitud: ["magnitud"],
      danos_via: ["danosViaM"],
      clima: ["clima"],
      acceso_vehicular: ["accesoVehicular"],
      otros_datos: ["otrosDatos"],
    };
    return [...propios[d.id], campoDeFundamento(d.id)];
  }),
];

/** Lo que dice cada falta de la clasificación y de la ubicación, campo por campo (los mensajes del dominio). */
function faltasDelDominio(errores: readonly ErrorDeCampo[], faltas: Faltas, aCampo: (campo: string) => string | null) {
  for (const { campo, mensaje } of errores) {
    const destino = aCampo(campo);
    if (destino) faltas[destino] ??= `${mensaje}.`;
  }
}

/**
 * Los topes del esquema `datosDeSuceso` (`http/esquemasDeSucesos.ts`), que son lo que entra en las columnas de
 * `0002-suceso.sql`: la pantalla rechaza antes de enviar lo que la API rechazaría con un 400 (T1-327).
 */
const KM_MAXIMO = 999_999.999; // numeric(9, 3)
const DANOS_VIA_M_MAXIMO = 99_999_999.9; // numeric(9, 1)
const CANTIDAD_MAXIMA = 2_147_483_647; // integer

const KM_VALIDO = (km: number) => Number.isFinite(km) && km >= 0 && km <= KM_MAXIMO;

/**
 * Las faltas del formulario antes de enviar: la hora, el ramal y el km que exige el alta (REQ-SUC-001), la
 * clasificación (REQ-SUC-002), números bien escritos y el fundamento de cada «no aplica». Para informar, además,
 * cada uno de los once que falte (SO-PE-001 V.1.1.1): no pasa a «informado» sin completarlo o justificarlo.
 */
export function validarAviso(f: Formulario, { informar }: { informar: boolean }): Faltas {
  const faltas: Faltas = {};
  if (!f.linea) faltas.linea = "Elegí la línea.";
  if (!f.ramal) faltas.ramal = "Elegí el ramal.";
  if (f.km.trim() !== "" && !KM_VALIDO(leerNumero(f.km))) {
    faltas.km = "El km es un número desde cero y hasta 999.999,999, con coma decimal, como 12,400.";
  }
  if (f.horaSuceso.trim() === "") faltas.horaSuceso = "Indicá la fecha y hora del suceso.";
  if (f.horaConocimiento.trim() === "") {
    faltas.horaConocimiento = "Indicá cuándo lo supo el centro de control (con «Ahora», la hora oficial).";
  }
  faltasDelDominio(
    erroresDelAlta({
      horaSuceso: instanteOficial(f.horaSuceso),
      horaConocimiento: instanteOficial(f.horaConocimiento),
      ramal: f.ramal,
      km: numeroONulo(f.km),
    }),
    faltas,
    (campo) => (campo === "ramal" ? null : campo),
  );
  if (faltas.km && f.km.trim() === "") faltas.km = "Indicá el km, como 12,400.";

  if (!f.clase) faltas.clase = "Elegí si es un accidente o un incidente.";
  if (!f.gravedad) faltas.gravedad = "Elegí la gravedad.";
  for (const campo of ["fatales", "heridosGraves", "heridosLeves"] as const) {
    const n = leerCantidad(f[campo]);
    if (Number.isNaN(n)) faltas[campo] = "Una cantidad de personas: un entero desde cero.";
    else if (n > CANTIDAD_MAXIMA) faltas[campo] = "Una cantidad de personas: hasta 2.147.483.647.";
  }
  if (f.clase && f.gravedad) {
    faltasDelDominio(
      revisarClasificacion({
        clase: f.clase as Clase,
        categoria: f.categoria || null,
        subtipo: f.subtipo || null,
        gravedad: f.gravedad,
        victimas: victimasDe(f),
      }).errores,
      faltas,
      (campo) => (campo === "victimas" ? "fatales" : campo.startsWith("victimas.") ? null : campo),
    );
  } else if (f.clase === "accidente" && !f.categoria) {
    faltas.categoria = "Elegí el tipo de accidente (técnico 2.1.1.1).";
  }
  if (f.danosViaM.trim() !== "") {
    const metros = leerNumero(f.danosViaM);
    if (!(metros >= 0)) faltas.danosViaM = "Metros de vía dañada: un número desde cero.";
    else if (metros > DANOS_VIA_M_MAXIMO) faltas.danosViaM = "Metros de vía dañada: hasta 99.999.999,9.";
  }

  for (const marca of noAplicaDe(f)) {
    if (marca.fundamento === "") {
      faltas[campoDeFundamento(marca.dato)] = "Escribí por qué no aplica: «no aplica» lleva su fundamento.";
    }
  }
  if (informar) {
    for (const dato of faltantesDelAviso(f)) {
      const campo = CAMPO_DEL_DATO[dato.id];
      faltas[campo] ??= `Falta «${dato.nombre}»: completalo o marcá «no aplica» con su fundamento.`;
    }
  }
  return faltas;
}

function victimasDe(f: Formulario) {
  return {
    fatales: leerCantidad(f.fatales),
    heridosGraves: leerCantidad(f.heridosGraves),
    heridosLeves: leerCantidad(f.heridosLeves),
  };
}

/** El cuerpo del alta (`POST /sucesos`), con la empresa fuera: la pone la API con el usuario. */
export function cuerpoDelAviso(f: Formulario) {
  const persona = (v: string) => (v.trim() === "" ? null : { nombre: v.trim() });
  return {
    linea: f.linea,
    ramal: f.ramal || null,
    km: numeroONulo(f.km),
    horaSuceso: instanteOficial(f.horaSuceso),
    horaConocimiento: instanteOficial(f.horaConocimiento),
    clase: f.clase as Clase,
    categoria: f.categoria || null,
    subtipo: f.subtipo || null,
    gravedad: f.gravedad,
    victimas: victimasDe(f),
    interrumpe: f.interrumpe,
    marcas: { incendio: f.incendio, derrame: f.derrame, danoAmbiental: f.danoAmbiental },
    afectaViaPrincipal: siNo(f.afectaViaPrincipal),
    tren: textoONulo(f.tren),
    locomotora: textoONulo(f.locomotora),
    conductor: persona(f.conductor),
    jefeTren: persona(f.jefeTren),
    origen: textoONulo(f.origen),
    destino: textoONulo(f.destino),
    magnitud: f.magnitud.trim() === "" ? null : { vagones: [], detalle: f.magnitud.trim() },
    danosViaM: numeroONulo(f.danosViaM),
    clima: textoONulo(f.clima),
    accesoVehicular: siNo(f.accesoVehicular),
    otrosDatos: textoONulo(f.otrosDatos),
    noAplica: noAplicaDe(f),
  };
}

export type CuerpoDelAviso = ReturnType<typeof cuerpoDelAviso>;

const CAMPOS_DEL_FORMULARIO = new Set(ORDEN_DE_CAMPOS);
const SUBCAMPOS: Record<string, string> = {
  "victimas.fatales": "fatales",
  "victimas.heridosGraves": "heridosGraves",
  "victimas.heridosLeves": "heridosLeves",
  victimas: "fatales",
  "marcas.incendio": "incendio",
  "marcas.derrame": "derrame",
  "marcas.danoAmbiental": "danoAmbiental",
};
const ES_DATO = (campo: string): campo is DatoMinimoId => campo in CAMPO_DEL_DATO;

/**
 * El campo del formulario al que corresponde un error de la API: los de dominio (`km`, `victimas.fatales`, un dato de
 * los once, `noAplica.0.fundamento`) y los de validación de entrada (`/km`, `/conductor/nombre`). `null` si no es de
 * ningún campo.
 */
export function campoDeLaApi(campo: string, noAplica: readonly NoAplica[]): string | null {
  const ruta = campo.replace(/^\//, "").replaceAll("/", ".");
  if (SUBCAMPOS[ruta]) return SUBCAMPOS[ruta];
  const marca = ruta.match(/^noAplica\.(\d+)\./);
  if (marca) {
    const dato = noAplica[Number(marca[1])]?.dato;
    return dato ? campoDeFundamento(dato) : null;
  }
  if (ES_DATO(ruta)) return CAMPO_DEL_DATO[ruta];
  const raiz = ruta.split(".")[0] ?? ruta;
  return CAMPOS_DEL_FORMULARIO.has(raiz) ? raiz : null;
}

export type Problema = {
  /** El código estable de la API (`plataforma/nucleo/src/errores.ts`): un error que no es suyo no lo trae. */
  codigo?: string;
  title?: string;
  detail?: string;
  errores?: readonly { campo: string; mensaje: string }[];
};

/**
 * Las faltas de un 4xx de la API (problem+json con `errores`) puestas junto a cada campo, para corregir sin perder lo
 * escrito. Lo que no es de ningún campo va al mensaje general.
 */
export function faltasDeProblema(
  problema: Problema,
  noAplica: readonly NoAplica[],
): { faltas: Faltas; mensaje: string } {
  const faltas: Faltas = {};
  const sueltas: string[] = [];
  for (const { campo, mensaje } of problema.errores ?? []) {
    const destino = campoDeLaApi(campo, noAplica);
    if (destino) faltas[destino] ??= mensaje;
    else sueltas.push(mensaje);
  }
  const titulo = problema.title ?? problema.detail ?? "La API rechazó el aviso.";
  return { faltas, mensaje: [titulo.endsWith(".") ? titulo : `${titulo}.`, ...sueltas].join(" ") };
}

/**
 * Por qué no pasó a informado un suceso ya registrado, y qué se le ofrece a la persona (T1-105): un 409 es un conflicto
 * de versión y un 422 un error de validación, que reenviar la misma versión no arregla; con 5xx o sin red no se sabe si
 * pasó, así que se verifica antes de reenviar; un 401 o 403 es un rechazo de la sesión o del rol.
 */
export type FallaAlInformar = { tipo: "conflicto" | "validacion" | "sin-confirmar" | "rechazo"; mensaje: string };

export function fallaAlInformar(estado: number, mensaje: string, problema: Problema): FallaAlInformar {
  if (estado === 0 || estado >= 500) return { tipo: "sin-confirmar", mensaje };
  if (estado === 401 || estado === 403) return { tipo: "rechazo", mensaje };
  if (estado === 409) return { tipo: "conflicto", mensaje };
  const titulo = problema.title ?? problema.detail ?? mensaje;
  const partes = [titulo, ...(problema.errores ?? []).map((e) => e.mensaje)];
  return {
    tipo: "validacion",
    mensaje: partes.map((p, i) => (i < partes.length - 1 && !p.endsWith(".") ? `${p}.` : p)).join(" "),
  };
}

/**
 * Qué hacer con el suceso releído antes de reintentar el paso a informado: si ya está informado, nada que reenviar; si
 * cambió desde lo que se vio (otra versión u otro estado), se muestra el conflicto; si sigue igual, se informa con su
 * versión. Así «Reintentar» nunca reenvía a ciegas la versión de un intento que falló.
 */
export function despuesDeReleer(
  visto: { version: number; estado: string },
  releido: { version: number; estado: string },
): "informado" | "cambio" | "informar" {
  if (releido.estado === "informado") return "informado";
  if (releido.version !== visto.version || releido.estado !== visto.estado) return "cambio";
  return "informar";
}

// --- Catálogos para los selectores --------------------------------------------------------------------------------

export const CLASES: readonly { valor: Clase; texto: string }[] = [
  { valor: "accidente", texto: "Accidente ferroviario" },
  { valor: "incidente", texto: "Incidente (incidencia operacional)" },
];

/** Técnico 2.1.1.1 y 2.1.1.9: las categorías de la clase elegida. */
export const categoriasDe = (clase: "" | Clase) =>
  CATEGORIAS.filter((c) => c.clase === clase).map((c) => ({ valor: c.id as string, texto: c.nombre }));

/** Los subtipos de la categoría (o de la incidencia operacional, si es un incidente sin categoría). */
export function subtiposDe(clase: "" | Clase, categoria: string) {
  const id = clase === "incidente" ? "incidencia" : categoria;
  return (CATEGORIAS.find((c) => c.id === id)?.subtipos ?? []).map((s) => ({ valor: s.id, texto: s.nombre }));
}

/** SO-001 III.1.3 y III.2: las gravedades de la clase elegida, con su definición. */
export const gravedadesDe = (clase: "" | Clase) =>
  GRAVEDADES.filter((g) => g.clase === clase).map((g) => ({
    valor: g.id as string,
    texto: g.nombre,
    detalle: g.detalle,
  }));

/** Ramales por línea que el usuario ve, como los devuelve `GET /red/ramales` (los filtra la API por su alcance). */
export type RamalesPorLinea = {
  lineas: { codigo: string; nombre: string; ramales: { id: string; nombre: string }[] }[];
};

/**
 * Cómo se nombra el ramal del suceso en pantalla (REQ-SUC-001: la ubicación es por ramal y km): con su nombre del
 * catálogo de la red y no con su id. Si el catálogo ya lo nombra «Ramal …», no se repite. Si el ramal no está entre los
 * que ve el usuario, se muestra el id y se aclara por qué (T1-131).
 */
export function nombreDelRamal(lineas: RamalesPorLinea["lineas"], id: string): string {
  const ramal = lineas.flatMap((l) => l.ramales).find((r) => r.id === id);
  if (!ramal) return `Ramal con id ${id} (no figura entre los ramales de tu alcance)`;
  return /^ramal\s/i.test(ramal.nombre) ? ramal.nombre : `Ramal ${ramal.nombre}`;
}
