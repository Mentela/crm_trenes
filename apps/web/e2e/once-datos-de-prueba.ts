// La regla de los once datos del aviso inicial (REQ-SUC-001; SO-PE-001 V.1.1.1) que aplica la API de sucesos de prueba
// del e2e. Es una réplica de `modulos/sucesos/src/dominio/onceDatos.ts`: el módulo no la publica por un export (solo
// `contratos`, `http`, `web`, `worker` y `migraciones`), y `apps/web` no puede importar su `dominio/`. Para que la
// réplica no se aparte de la regla real, `src/onceDatosDePrueba.test.ts` le manda los mismos avisos a la API real
// (`@crm/sucesos/http`, contra PostgreSQL) y a esta, y compara las respuestas: si la API de prueba aceptara lo que la
// real rechaza, el e2e daría verde con la pantalla mal (revisión de la PR #140, T1-132).
//
// Sin dependencias de Node ni de Playwright: la usan la API de prueba y el test de comparación.

export type ErrorDeCampo = { campo: string; mensaje: string };

/**
 * El conductor o el jefe de tren (dato reservado, Ley 25.326). La API real lo recibe como objeto, ausente o `null`, que
 * vale lo mismo que ausente (T1-173): no se guarda persona y el dato queda faltante. Lo demás lo resuelve el esquema
 * (`aplicarEsquema`).
 */
export type PersonaDelAviso = { nombre?: string | null; legajo?: string | null } | null;

export type MarcaNoAplica = { dato: string; fundamento: string };

/** Lo del cuerpo del alta que mira la regla de los once datos. */
export type AvisoDePrueba = {
  ramal?: string | null;
  km?: number | null;
  horaSuceso?: string | null;
  horaConocimiento?: string | null;
  tren?: string | null;
  locomotora?: string | null;
  conductor?: PersonaDelAviso;
  jefeTren?: PersonaDelAviso;
  origen?: string | null;
  destino?: string | null;
  afectaViaPrincipal?: boolean | null;
  magnitud?: { vagones: readonly unknown[]; detalle: string } | null;
  danosViaM?: number | null;
  clima?: string | null;
  accesoVehicular?: boolean | null;
  otrosDatos?: string | null;
  noAplica?: readonly MarcaNoAplica[];
};

const texto = (v: string | null | undefined) => typeof v === "string" && v.trim() !== "";
const definido = (v: boolean | null | undefined) => typeof v === "boolean";
/** Como `personaONula` de la aplicación: alcanza con el nombre o el legajo, sin espacios sueltos. */
const persona = (p: PersonaDelAviso | undefined) => texto(p?.nombre) || texto(p?.legajo);

const ISO_CON_ZONA = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(:\d{2}(\.\d{1,9})?)?(Z|[+-]\d{2}:\d{2})$/;
/** ISO 8601 con zona y una fecha que existe: el 30 de febrero no se corre al 2 de marzo. */
function horaValida(v: string | null | undefined): boolean {
  const m = typeof v === "string" ? v.match(ISO_CON_ZONA) : null;
  if (!m || !Number.isFinite(Date.parse(v as string))) return false;
  const [anio, mes, dia, hora, minuto] = m.slice(1, 6).map(Number) as [number, number, number, number, number];
  const fecha = new Date(Date.UTC(anio, mes - 1, dia));
  return fecha.getUTCMonth() === mes - 1 && fecha.getUTCDate() === dia && hora < 24 && minuto < 60;
}
/** El km es un número finito desde cero (la ubicación va siempre por ramal y km). */
const kmValido = (v: number | null | undefined) => typeof v === "number" && Number.isFinite(v) && v >= 0;

type Dato = { id: string; nombre: string; admiteNoAplica: boolean; completo: (a: AvisoDePrueba) => boolean };

/** SO-PE-001 V.1.1.1: los once datos mínimos, en su orden; la fecha y hora y el lugar se informan siempre. */
export const DATOS_DEL_AVISO: readonly Dato[] = [
  { id: "fecha_hora", nombre: "Fecha y hora", admiteNoAplica: false, completo: (a) => horaValida(a.horaSuceso) },
  {
    id: "tren",
    nombre: "Tren y locomotora",
    admiteNoAplica: true,
    completo: (a) => texto(a.tren) && texto(a.locomotora),
  },
  {
    id: "conductor",
    nombre: "Conductor y jefe de tren",
    admiteNoAplica: true,
    completo: (a) => persona(a.conductor) && persona(a.jefeTren),
  },
  {
    id: "origen_destino",
    nombre: "Origen y destino",
    admiteNoAplica: true,
    completo: (a) => texto(a.origen) && texto(a.destino),
  },
  {
    id: "lugar",
    nombre: "Lugar: ramal y kilómetro",
    admiteNoAplica: false,
    completo: (a) => texto(a.ramal) && kmValido(a.km),
  },
  {
    id: "via_principal",
    nombre: "Si afecta la vía principal",
    admiteNoAplica: true,
    completo: (a) => definido(a.afectaViaPrincipal),
  },
  {
    id: "magnitud",
    nombre: "Magnitud: vagones afectados y posición",
    admiteNoAplica: true,
    completo: (a) => !!a.magnitud && (a.magnitud.vagones.length > 0 || texto(a.magnitud.detalle)),
  },
  {
    id: "danos_via",
    nombre: "Daños en la vía y longitud",
    admiteNoAplica: true,
    completo: (a) => typeof a.danosViaM === "number" && Number.isFinite(a.danosViaM) && a.danosViaM >= 0,
  },
  { id: "clima", nombre: "Estado del tiempo", admiteNoAplica: true, completo: (a) => texto(a.clima) },
  {
    id: "acceso_vehicular",
    nombre: "Acceso vehicular",
    admiteNoAplica: true,
    completo: (a) => definido(a.accesoVehicular),
  },
  { id: "otros_datos", nombre: "Otra información útil", admiteNoAplica: true, completo: (a) => texto(a.otrosDatos) },
];

/**
 * Lo que impide el alta (SO-PE-001 V.1.1.1; contrato 24.3.1): la hora del suceso y la de conocimiento en ISO 8601 con
 * zona, la de conocimiento nunca antes que la del suceso (técnico 8.3.1), el ramal y el km desde cero.
 */
export function erroresDelAlta(a: AvisoDePrueba): ErrorDeCampo[] {
  const errores: ErrorDeCampo[] = [];
  if (!horaValida(a.horaSuceso)) {
    errores.push({ campo: "horaSuceso", mensaje: "Falta la hora del suceso (ISO 8601 con zona horaria)" });
  }
  if (!horaValida(a.horaConocimiento)) {
    errores.push({ campo: "horaConocimiento", mensaje: "Falta la hora de conocimiento (ISO 8601 con zona horaria)" });
  } else if (
    horaValida(a.horaSuceso) &&
    Date.parse(a.horaConocimiento as string) < Date.parse(a.horaSuceso as string)
  ) {
    errores.push({
      campo: "horaConocimiento",
      mensaje: "La hora de conocimiento no puede ser anterior a la del suceso",
    });
  }
  if (!texto(a.ramal)) errores.push({ campo: "ramal", mensaje: "Falta el ramal" });
  if (!kmValido(a.km)) errores.push({ campo: "km", mensaje: "Falta el km (un número desde cero)" });
  return errores;
}

/** Lo que está mal en las marcas «no aplica»: sin fundamento, repetidas o para la fecha y hora o el lugar. */
export function erroresDeNoAplica(noAplica: readonly MarcaNoAplica[]): ErrorDeCampo[] {
  const errores: ErrorDeCampo[] = [];
  const vistos = new Set<string>();
  noAplica.forEach((marca, i) => {
    const dato = DATOS_DEL_AVISO.find((d) => d.id === marca.dato);
    if (!dato) {
      errores.push({ campo: `noAplica.${i}.dato`, mensaje: `"${marca.dato}" no es uno de los once datos mínimos` });
    } else if (!dato.admiteNoAplica) {
      errores.push({ campo: `noAplica.${i}.dato`, mensaje: `«${dato.nombre}» se informa siempre` });
    } else if (vistos.has(dato.id)) {
      errores.push({ campo: `noAplica.${i}.dato`, mensaje: `«${dato.nombre}» está marcado dos veces` });
    }
    if (dato) vistos.add(dato.id);
    if (!texto(marca.fundamento)) {
      errores.push({ campo: `noAplica.${i}.fundamento`, mensaje: "«No aplica» lleva su fundamento" });
    }
  });
  return errores;
}

/** Los datos de los once que faltan sin una marca «no aplica» válida: la lista que queda guardada en el suceso. */
export function datosFaltantes(a: AvisoDePrueba): string[] {
  const justificados = new Set(
    (a.noAplica ?? [])
      .filter((m) => texto(m.fundamento) && DATOS_DEL_AVISO.some((d) => d.id === m.dato && d.admiteNoAplica))
      .map((m) => m.dato),
  );
  return DATOS_DEL_AVISO.filter((d) => !d.completo(a) && !justificados.has(d.id)).map((d) => d.id);
}

/** Los campos del alta con el esquema `persona` de la API real (`modulos/sucesos/src/http/esquemasDeSucesos.ts`). */
const PERSONAS = ["conductor", "jefeTren"] as const;
/** Las propiedades de `persona`, en el orden del esquema, con su `maxLength`; las demás se descartan. */
const PROPIEDADES_DE_PERSONA = [
  ["nombre", 200],
  ["legajo", 40],
] as const;

const FUERA_DEL_ENUM = "must be equal to one of the allowed values";
/** `maxLength` de `noAplica[].fundamento` y `maxItems` de `noAplica` en el esquema real. */
const MAX_FUNDAMENTO = 2000;
const MAX_MARCAS = 11;

/** Lo que pasó por el esquema: el valor que llega al caso de uso, o el primer error (Ajv corta en el primero). */
type Paso<T> = { valor: T } | { error: ErrorDeCampo };

const esObjeto = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
/** `coerceTypes: "array"` de Fastify: un arreglo de un solo elemento se convierte como si fuera ese elemento. */
const desenvolver = (v: unknown) => (Array.isArray(v) && v.length === 1 ? v[0] : v);
const largo = (campo: string, texto: string, maxLength: number): Paso<string> =>
  // Ajv cuenta caracteres Unicode, no unidades UTF-16.
  [...texto].length > maxLength
    ? { error: { campo, mensaje: `must NOT have more than ${maxLength} characters` } }
    : { valor: texto };

/**
 * `type: "string"` con la coerción de Fastify (lo midió la PR #185 contra la real): números y booleanos pasan a texto,
 * `null` a `""` y un arreglo de un elemento vale por ese elemento; lo demás es 400.
 */
function textoDelEsquema(v: unknown, campo: string, maxLength: number): Paso<string> {
  const dato = desenvolver(v);
  if (typeof dato === "string") return largo(campo, dato, maxLength);
  if (typeof dato === "number" || typeof dato === "boolean") return largo(campo, String(dato), maxLength);
  if (dato === null) return { valor: "" };
  return { error: { campo, mensaje: "must be string" } };
}

/**
 * `type: ["string", "null"]`: el texto o `null` pasan tal cual; si no, se convierte el valor (o el único elemento del
 * arreglo) como texto primero (número o booleano a texto, `null` a `""`) y después como `null` (`""`); lo demás es 400.
 */
function textoONuloDelEsquema(v: unknown, campo: string, maxLength: number): Paso<string | null> {
  if (v === null) return { valor: null };
  if (typeof v === "string") return largo(campo, v, maxLength);
  const dato = desenvolver(v);
  if (typeof dato === "number" || typeof dato === "boolean") return largo(campo, String(dato), maxLength);
  if (dato === null) return { valor: "" };
  if (dato === "") return { valor: null };
  return { error: { campo, mensaje: "must be string,null" } };
}

/**
 * `persona` de la API real (T1-173): `type: ["object", "null"]` con `additionalProperties: false`, que Fastify cumple
 * descartando lo que no declara (`removeAdditional`). Por coerción `""`, `0` y `false` (o un arreglo con uno de ellos)
 * se vuelven `null`; cualquier otro valor que no sea objeto (texto, número, `true`, arreglo) es 400.
 */
function personaDelEsquema(v: unknown, campo: string): Paso<PersonaDelAviso> {
  if (v === null) return { valor: null };
  if (!esObjeto(v)) {
    const dato = desenvolver(v);
    if (dato === "" || dato === 0 || dato === false) return { valor: null };
    return { error: { campo, mensaje: "must be object,null" } };
  }
  const persona: { nombre?: string | null; legajo?: string | null } = {};
  for (const [propiedad, maxLength] of PROPIEDADES_DE_PERSONA) {
    if (v[propiedad] === undefined) continue;
    const paso = textoONuloDelEsquema(v[propiedad], `${campo}/${propiedad}`, maxLength);
    if ("error" in paso) return paso;
    persona[propiedad] = paso.valor;
  }
  return { valor: persona };
}

/**
 * `noAplica` de la API real: arreglo de hasta once marcas, cada una un objeto con `dato` (enum de los once, así que uno
 * desconocido es 400 y no llega a la regla) y `fundamento` (texto), las dos obligatorias; lo demás se descarta.
 */
function marcasDelEsquema(v: unknown): Paso<readonly MarcaNoAplica[] | undefined> {
  if (v === undefined) return { valor: undefined };
  if (esObjeto(v)) return { error: { campo: "/noAplica", mensaje: "must be array" } };
  const lista: unknown[] = Array.isArray(v) ? v : [v];
  if (lista.length > MAX_MARCAS) {
    return { error: { campo: "/noAplica", mensaje: `must NOT have more than ${MAX_MARCAS} items` } };
  }
  const marcas: MarcaNoAplica[] = [];
  for (const [i, marca] of lista.entries()) {
    const ruta = `/noAplica/${i}`;
    if (!esObjeto(marca)) return { error: { campo: ruta, mensaje: "must be object" } };
    for (const requerida of ["dato", "fundamento"]) {
      if (marca[requerida] === undefined) {
        return { error: { campo: ruta, mensaje: `must have required property '${requerida}'` } };
      }
    }
    const dato = textoDelEsquema(marca.dato, `${ruta}/dato`, Number.POSITIVE_INFINITY);
    if ("error" in dato) return dato;
    if (!DATOS_DEL_AVISO.some((d) => d.id === dato.valor)) {
      return { error: { campo: `${ruta}/dato`, mensaje: FUERA_DEL_ENUM } };
    }
    const fundamento = textoDelEsquema(marca.fundamento, `${ruta}/fundamento`, MAX_FUNDAMENTO);
    if ("error" in fundamento) return fundamento;
    marcas.push({ dato: dato.valor, fundamento: fundamento.valor });
  }
  return { valor: marcas };
}

/**
 * Lo que hace el esquema JSON de la API real antes de la regla, en el orden de sus propiedades: el conductor y el jefe
 * de tren (objeto, ausente o `null`; propiedades extra descartadas) y el dato de cada marca «no aplica» (uno de los
 * once). Devuelve el aviso como lo recibe el caso de uso, o el primer error (400, con el error de Ajv como lo normaliza
 * `apps/api`). Solo replica lo que toca a los once datos: el resto del esquema no cambia la regla.
 */
export function aplicarEsquema<T extends AvisoDePrueba>(a: T): { aviso: T } | { errores: ErrorDeCampo[] } {
  const aviso: T = { ...a };
  for (const campo of PERSONAS) {
    if (a[campo] === undefined) continue;
    const paso = personaDelEsquema(a[campo], `/${campo}`);
    if ("error" in paso) return { errores: [paso.error] };
    aviso[campo] = paso.valor;
  }
  if ("noAplica" in a) {
    const marcas = marcasDelEsquema(a.noAplica);
    if ("error" in marcas) return { errores: [marcas.error] };
    aviso.noAplica = marcas.valor;
  }
  return { aviso };
}

/**
 * La respuesta del alta según los once datos, en el orden en que valida la API real: primero el esquema (400),
 * después lo que impide el alta (422 sin mirar las marcas), las marcas «no aplica» (422) y, si todo está bien, el
 * suceso queda registrado con los datos que le faltan para informarlo y el aviso como lo dejó el esquema.
 */
export function revisarAlta<T extends AvisoDePrueba>(
  entrada: T,
):
  | { estado: 400 | 422; titulo: string; errores: ErrorDeCampo[] }
  | { estado: 201; datosFaltantes: string[]; aviso: T } {
  const esquema = aplicarEsquema(entrada);
  if ("errores" in esquema) return { estado: 400, titulo: "Solicitud rechazada", errores: esquema.errores };
  const a = esquema.aviso;
  const delAlta = erroresDelAlta(a);
  if (delAlta.length > 0) return { estado: 422, titulo: "Al aviso le faltan datos obligatorios", errores: delAlta };
  const deNoAplica = erroresDeNoAplica(a.noAplica ?? []);
  if (deNoAplica.length > 0) return { estado: 422, titulo: "Marca «no aplica» inválida", errores: deNoAplica };
  return { estado: 201, datosFaltantes: datosFaltantes(a), aviso: a };
}
