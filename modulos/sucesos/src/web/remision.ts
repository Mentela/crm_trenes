// Modelo de la presentación del parte diario y del registro semestral a la CNRT (T1-451; REQ-SUC-014 y REQ-SUC-018;
// técnico 8.4; contrato 7.6.5.1 y 24): lo que devuelven las rutas de T1-72, T1-452 y T1-474, quién puede qué, los
// textos y lo que se revisa antes de mandar. Lógica pura y sin dependencias de Node. Los catálogos repiten los del
// dominio, que arrastra `@crm/nucleo`; `remision.test.ts` verifica que coincidan. La API autoriza y valida cada pedido:
// lo de acá es para no ofrecer lo que se sabe que no puede y para decir cómo corregir.
import {
  ErrorDeApi,
  LINEAS,
  type Pedir,
  pedir,
  puedeEscribir,
  SIN_RESTRICCION,
  type TonoInsignia,
  type UsuarioWeb,
} from "@crm/ui";
import { conRelojDelServidor, leer, mensajeDeError, problemaDe } from "./api.ts";
import { fechaHora } from "./detalle.ts";
import { diaLegible } from "./informes.ts";
import { type Faltas, instanteOficial, type Problema, RUTA_DE_SUCESOS } from "./modelo.ts";

export type TipoDeDocumento = "parte_diario" | "registro_semestral";
export type EstadoDeLaRemision = "pendiente" | "vencida" | "a_validar" | "cumplida" | "cumplida_tarde";
export type Decision = "aprobada" | "rechazada";

export type RemisionDelPeriodo = {
  vence: string;
  estado: EstadoDeLaRemision;
  cumplidaEn: string | null;
  aValidarEn: string | null;
};

export type EnvioALaCnrt = {
  id: string;
  documentoId: string;
  huella: string;
  enviadoEn: string;
  registradoEn: string;
  canal: string;
  /** Null, como la constancia y quién lo registró, para quien no es del concesionario (Ley 25.326, art. 4). */
  destinatario: string | null;
  constancia: string | null;
  registradoPor: string | null;
  archivo: { huella: string; tipo: string } | null;
  aValidar: boolean;
  /** Está a validar y lo puede decidir quien mira: lo dice la API, que conoce su cargo. */
  puedeValidar: boolean;
  validacion: { id: string; decision: Decision; decididaEn: string; fundamento: string | null } | null;
  rechazoAnterior: {
    id: string;
    /** Null, como `documentoId`, si quien mira no ve ese documento. */
    envioId: string | null;
    documentoId: string | null;
    decididaEn: string;
    fundamento: string | null;
  } | null;
  anulacion: {
    id: string;
    anuladoEn: string;
    causa: string | null;
    anuladoPor: string | null;
    motivo: string | null;
  } | null;
};

export type TextoReservado = { numero: string; campo: "causas" | "medidas" };

export type DocumentoALaCnrt = {
  id: string;
  empresa: string;
  linea: string;
  tipo: TipoDeDocumento;
  periodo: string;
  version: number;
  corte: string;
  huella: string;
  sucesos: number;
  textosReservados: TextoReservado[];
  emitidoEn: string;
  remision: RemisionDelPeriodo;
  envios: EnvioALaCnrt[];
};

/** Un período de una línea: lo que se remite de una vez. */
export type PeriodoARemitir = { tipo: TipoDeDocumento; linea: string; periodo: string };

/**
 * La remisión como está ahora: la API dijo `pendiente` al leerla y el plazo pudo vencer con la página abierta. El plazo
 * se cumple hasta el instante de `vence` inclusive (`dominio/remisionALaCnrt.ts`).
 */
export const alDia = (remision: RemisionDelPeriodo, ahora: Date): RemisionDelPeriodo =>
  remision.estado === "pendiente" && ahora.getTime() > Date.parse(remision.vence)
    ? { ...remision, estado: "vencida" }
    : remision;

/** Que se registró un envío y se anuló, cuando el documento no se ve: sin nada que lo nombre (T1-633; Ley 25.326, art. 4). */
export type EnvioAnulado = PeriodoARemitir & { registradoEn: string; anuladoEn: string; causa: string | null };

/** Los documentos de un período con sus envíos. */
export type DocumentosDelPeriodo = {
  /** Si no, `documentos` va vacío aunque haya alguno: no se sabe cómo está la remisión (contrato 7.2.10.2). */
  veTodasLasEmpresas: boolean;
  documentos: DocumentoALaCnrt[];
  /** Cuánto adelanta el reloj del servidor al del navegador. */
  desfaseDelServidor: number;
};

// --- Rutas ----------------------------------------------------------------------------------------------------------

export const RUTA_DE_DOCUMENTOS = `${RUTA_DE_SUCESOS}/documentos-a-la-cnrt`;
export const RUTA_DE_ENVIOS = `${RUTA_DE_SUCESOS}/envios-a-la-cnrt`;
const rutaDelDocumento = (id: string) => `${RUTA_DE_DOCUMENTOS}/${encodeURIComponent(id)}`;
const rutaDelEnvio = (id: string) => `${RUTA_DE_ENVIOS}/${encodeURIComponent(id)}`;

/** Entran todos: la API no emite más de 50 documentos por período. */
const LIMITE = 50;

const PROHIBIDO = "Tu rol no permite ver los documentos para la CNRT.";

/** Todos los documentos del período con sus envíos, del más reciente al más viejo. */
export async function leerDocumentos(
  { tipo, linea, periodo }: PeriodoARemitir,
  { senal, cliente = pedir }: { senal?: AbortSignal; cliente?: Pedir } = {},
): Promise<DocumentosDelPeriodo> {
  let desfaseDelServidor = 0;
  const consulta = new URLSearchParams({ tipo, linea, periodo, limite: String(LIMITE) });
  const { veTodasLasEmpresas, documentos } = await leer<{ veTodasLasEmpresas: boolean; documentos: { id: string }[] }>(
    `${RUTA_DE_DOCUMENTOS}?${consulta}`,
    {
      senal,
      cliente: conRelojDelServidor(cliente, (desfase) => {
        desfaseDelServidor = desfase;
      }),
      prohibido: PROHIBIDO,
    },
  );
  const conEnvios = await Promise.all(
    documentos.map((d) => leer<DocumentoALaCnrt>(rutaDelDocumento(d.id), { senal, cliente, prohibido: PROHIBIDO })),
  );
  return { veTodasLasEmpresas, documentos: conEnvios, desfaseDelServidor };
}

/** Los envíos anulados de los documentos del período que el usuario no ve (contrato 7.6.5.1 y 24). */
export async function leerEnviosAnulados(
  { tipo, linea, periodo }: PeriodoARemitir,
  { senal, cliente = pedir }: { senal?: AbortSignal; cliente?: Pedir } = {},
): Promise<EnvioAnulado[]> {
  const { envios } = await leer<{ envios: EnvioAnulado[] }>(
    `${RUTA_DE_ENVIOS}/anulados?${new URLSearchParams({ tipo, linea, periodo })}`,
    { senal, cliente, prohibido: PROHIBIDO },
  );
  return envios;
}

// --- Escrituras -----------------------------------------------------------------------------------------------------

export type Falla = {
  estado: number;
  titulo: string;
  mensaje: string;
  /** Lo que la API rechazó de cada campo. */
  faltas: Faltas;
  /** Lo que se ve puede no ser lo que hay: otra persona ya lo cambió, o no se sabe si se guardó. */
  recargar: boolean;
};
export type Resultado<T> = { ok: true; datos: T } | { ok: false; falla: Falla };

const frase = (texto: string) => (/[.!?]$/.test(texto) ? texto : `${texto}.`);

/** El campo del formulario de un error de la API: `corte`, `/corte` o `/archivo/contenido`. */
const campoDe = (campo: string) => campo.replace(/^\//, "").split(/[./]/)[0] ?? "";

/**
 * El motivo de un 5xx que la API explica (el 503 sin almacén de archivos). El detalle no se muestra: puede nombrar la
 * clave de un archivo. El 500 genérico tampoco: su «Ya quedó registrado» habla del error y se leería como el envío.
 */
const motivoDelServidor = ({ codigo, title }: Problema) =>
  codigo !== undefined && codigo !== "error-interno" ? title : undefined;

/** Lo que se dice de un rechazo: el motivo de la API, nunca un «no se pudo» a secas. */
export function fallaDe(estado: number, problema: Problema, campos: readonly string[]): Falla {
  const delServidor = estado >= 500 ? motivoDelServidor(problema) : undefined;
  if (delServidor) {
    return {
      estado,
      titulo: "No se guardó",
      mensaje: `${frase(delServidor)} Lo que cargaste sigue en el formulario.`,
      faltas: {},
      recargar: true,
    };
  }
  if (estado === 0 || estado >= 500) {
    return {
      estado,
      titulo: "No sabemos si se guardó",
      mensaje: `${mensajeDeError(estado)} Fijate primero si ya aparece acá. Lo que cargaste sigue en el formulario.`,
      faltas: {},
      recargar: true,
    };
  }
  const faltas: Faltas = {};
  const sueltas: string[] = [];
  for (const { campo, mensaje } of problema.errores ?? []) {
    const nombre = campoDe(campo);
    if (campos.includes(nombre)) faltas[nombre] ??= mensaje;
    else sueltas.push(mensaje);
  }
  const { title, detail } = problema;
  // El detalle de un 404 es el id de lo que no se encontró: no le dice nada a la persona.
  const conDetalle = detail && detail !== title && estado !== 404 ? detail : title;
  const motivo = estado === 401 ? mensajeDeError(401) : (conDetalle ?? mensajeDeError(estado));
  const partes = [motivo, ...sueltas];
  if (estado !== 401) partes.push("Lo que cargaste sigue en el formulario");
  return {
    estado,
    titulo: title && title !== motivo ? title : "No se guardó",
    mensaje: partes.map(frase).join(" "),
    faltas,
    recargar: estado === 409 || estado === 404,
  };
}

async function escribir<T>(
  cliente: Pedir,
  ruta: string,
  cuerpo: unknown,
  campos: readonly string[],
): Promise<Resultado<T>> {
  try {
    const respuesta = await cliente(ruta, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(cuerpo),
    });
    if (respuesta.ok) return { ok: true, datos: (await respuesta.json()) as T };
    return { ok: false, falla: fallaDe(respuesta.status, await problemaDe(respuesta), campos) };
  } catch {
    return { ok: false, falla: fallaDe(0, {}, campos) };
  }
}

export const emitir = (periodo: PeriodoARemitir, corte: string, cliente: Pedir) =>
  escribir<DocumentoALaCnrt & { nuevo: boolean }>(
    cliente,
    RUTA_DE_DOCUMENTOS,
    { ...periodo, corte: instanteOficial(corte) },
    ["corte"],
  );

export type DatosDelEnvio = {
  /** `AAAA-MM-DDTHH:mm` en hora argentina. */
  enviadoEn: string;
  canal: string;
  destinatario: string;
  constancia: string;
  archivo: File | null;
  /** Se leyeron todas las causas y medidas (Ley 25.326). La API no la guarda: frena a quien no leyó. */
  leido: boolean;
};

export const ENVIO_VACIO: DatosDelEnvio = {
  enviadoEn: "",
  canal: "",
  destinatario: "",
  constancia: "",
  archivo: null,
  leido: false,
};

type EnvioConRemision = EnvioALaCnrt & { remision: RemisionDelPeriodo };

/** El contenido de un archivo en base64, como lo pide la API. */
const enBase64 = (archivo: File) =>
  new Promise<string>((listo, fallo) => {
    const lector = new FileReader();
    lector.onload = () => listo(String(lector.result).split(",")[1] ?? "");
    lector.onerror = () => fallo(lector.error);
    lector.readAsDataURL(archivo);
  });

export async function registrarEnvio(
  documento: Pick<DocumentoALaCnrt, "id" | "huella">,
  datos: DatosDelEnvio,
  cliente: Pedir,
): Promise<Resultado<EnvioConRemision>> {
  let archivo: { tipo: string; contenido: string } | null = null;
  if (datos.archivo) {
    try {
      archivo = { tipo: datos.archivo.type, contenido: await enBase64(datos.archivo) };
    } catch {
      const faltas = { archivo: "No pudimos leer el archivo. Elegilo de nuevo." };
      return {
        ok: false,
        falla: { estado: 400, titulo: "No se guardó", mensaje: faltas.archivo, faltas, recargar: false },
      };
    }
  }
  return escribir(
    cliente,
    `${rutaDelDocumento(documento.id)}/envios`,
    {
      huella: documento.huella,
      enviadoEn: instanteOficial(datos.enviadoEn),
      canal: datos.canal,
      destinatario: datos.destinatario.trim(),
      constancia: datos.constancia.trim(),
      archivo,
    },
    ["enviadoEn", "canal", "destinatario", "constancia", "archivo"],
  );
}

/** Si hubo un rechazo antes en el período, se nombra: decide quien lo tiene a la vista (T1-474). */
export const decidir = (
  envio: Pick<EnvioALaCnrt, "id" | "rechazoAnterior">,
  datos: { decision: string; fundamento: string },
  cliente: Pedir,
) =>
  escribir<EnvioConRemision>(
    cliente,
    `${rutaDelEnvio(envio.id)}/validacion`,
    {
      decision: datos.decision,
      fundamento: datos.fundamento.trim(),
      ...(envio.rechazoAnterior ? { rechazoAnteriorId: envio.rechazoAnterior.id } : {}),
    },
    ["decision", "fundamento"],
  );

/** Si el envío ya tiene una decisión, se nombra: quien anula sabe que la deja sin efecto (T1-452). */
export const anular = (
  envio: Pick<EnvioALaCnrt, "id" | "validacion">,
  datos: { causa: string; motivo: string },
  cliente: Pedir,
) =>
  escribir<EnvioConRemision>(
    cliente,
    `${rutaDelEnvio(envio.id)}/anulacion`,
    {
      causa: datos.causa,
      motivo: datos.motivo.trim(),
      ...(envio.validacion ? { validacionId: envio.validacion.id } : {}),
    },
    ["causa", "motivo"],
  );

// --- Descargas ------------------------------------------------------------------------------------------------------

const EXTENSIONES: Record<string, string> = { "application/pdf": "pdf", "image/jpeg": "jpg", "image/png": "png" };

export type Descarga = { ruta: string; nombre: string; tipo: string };

export const pdfDe = (d: Pick<DocumentoALaCnrt, "id" | "tipo" | "linea" | "periodo">): Descarga => ({
  ruta: `${rutaDelDocumento(d.id)}/pdf`,
  // El final del id distingue dos cortes del mismo período.
  nombre: `${d.tipo.replace("_", "-")}-${d.linea}-${d.periodo}-${d.id.slice(-6)}.pdf`,
  tipo: "application/pdf",
});

export const acuseDe = (envio: Pick<EnvioALaCnrt, "id">, tipo: string): Descarga => ({
  ruta: `${rutaDelEnvio(envio.id)}/archivo`,
  nombre: `acuse-${envio.id.slice(-6)}.${EXTENSIONES[tipo] ?? "bin"}`,
  tipo,
});

/** El archivo de una ruta de la API, con la sesión. Un `ErrorDeApi` con el mensaje para la persona si no llega. */
export async function leerArchivo({ ruta, tipo }: Descarga, cliente: Pedir): Promise<Blob> {
  let respuesta: Response;
  try {
    respuesta = await cliente(ruta, { headers: { accept: tipo } });
    if (respuesta.ok) return new Blob([await respuesta.arrayBuffer()], { type: tipo });
  } catch {
    throw new ErrorDeApi(0, mensajeDeError(0));
  }
  const problema = await problemaDe(respuesta);
  const { status } = respuesta;
  const detalle = problema.detail ?? problema.title;
  const motivo = status >= 500 ? motivoDelServidor(problema) : status === 403 ? detalle : undefined;
  throw new ErrorDeApi(status, motivo ? frase(motivo) : mensajeDeError(status, detalle));
}

// --- Quién puede ----------------------------------------------------------------------------------------------------

const VEDADOS = ["subcontratista", "operador", "cnrt"] as const;

/** Contrato 7.6.5.1 y 7.2.10.2: lo que se presenta a la CNRT es del concesionario, sin otro rol que lo vede. */
export const esDelConcesionario = (usuario: UsuarioWeb | null): usuario is UsuarioWeb =>
  usuario !== null &&
  puedeEscribir(usuario) &&
  usuario.roles.includes("concesionario") &&
  !VEDADOS.some((rol) => usuario.roles.includes(rol));

/** Registrar el envío y anularlo: el concesionario de la empresa del documento. */
export const puedePresentar = (usuario: UsuarioWeb | null, documento: Pick<DocumentoALaCnrt, "empresa">) =>
  esDelConcesionario(usuario) && usuario.empresa === documento.empresa;

/** Quien hizo algo, como lo guarda la API (`usuario:<id>`), es quien usa la pantalla. */
export const esPropio = (usuario: UsuarioWeb | null, actor: string | null) =>
  usuario !== null && actor === `usuario:${usuario.id}`;

/**
 * Por qué el usuario no decide sobre un envío a validar, o `null` si le toca (`puedeValidar` de la API). Contrato 24;
 * anexo IV 5.5: no decide quien lo registró ni, tras un rechazo, quien registró el rechazado.
 */
export function porQueNoDecide(
  usuario: UsuarioWeb | null,
  documento: Pick<DocumentoALaCnrt, "empresa">,
  envio: Pick<EnvioALaCnrt, "puedeValidar" | "registradoPor" | "rechazoAnterior">,
  delPeriodo: readonly EnvioALaCnrt[],
): string | null {
  if (envio.puedeValidar) return null;
  const DEL_CARGO = "Lo decide un Jefe de UP de la línea.";
  if (!puedePresentar(usuario, documento)) return DEL_CARGO;
  if (esPropio(usuario, envio.registradoPor)) {
    return "Lo registraste vos: lo tiene que decidir otra persona, un Jefe de UP de la línea.";
  }
  const rechazado = delPeriodo.find((e) => e.id === envio.rechazoAnterior?.envioId);
  if (rechazado && esPropio(usuario, rechazado.registradoPor)) {
    return "Registraste el envío que se rechazó antes: lo tiene que decidir otra persona, un Jefe de UP de la línea.";
  }
  return DEL_CARGO;
}

/** Las líneas que el usuario puede ver enteras: el documento lleva la línea entera (técnico 8.4.1). */
export const lineasEnteras = (permitido: {
  lineas: string | readonly string[];
  ramales: string | readonly string[];
}) =>
  permitido.ramales !== SIN_RESTRICCION
    ? []
    : LINEAS.filter((l) => permitido.lineas === SIN_RESTRICCION || permitido.lineas.includes(l.id));

// --- Textos ---------------------------------------------------------------------------------------------------------

export const ESTADOS_DE_LA_REMISION: Record<EstadoDeLaRemision, { texto: string; tono: TonoInsignia }> = {
  pendiente: { texto: "Pendiente", tono: "atencion" },
  vencida: { texto: "Vencida", tono: "alerta" },
  a_validar: { texto: "A validar", tono: "neutro" },
  cumplida: { texto: "Cumplida", tono: "exito" },
  cumplida_tarde: { texto: "Cumplida con atraso", tono: "alerta" },
};

/** Los canales escritos (`CANALES_DE_COMUNICACION` del dominio). */
export const CANALES_DEL_ENVIO: Record<string, string> = {
  correo_electronico: "Correo electrónico",
  nota: "Nota presentada en mesa de entradas",
  tramites_a_distancia: "Trámites a Distancia (TAD / GDE)",
};

/** Por qué dejó de valer un envío (`CAUSAS_DE_ANULACION` del dominio). La CNRT la ve siempre: en el documento o, si ya no lo ve, aparte (T1-633). */
export const CAUSAS_DE_LA_ANULACION: Record<string, string> = {
  rebotado: "Rebotó",
  cargado_por_error: "Cargado por error",
  documento_equivocado: "Documento equivocado",
  otra: "Otra",
};

/** Anulado antes de que se pidiera una causa (T1-474): no se inventa. */
export const causaDe = (causa: string | null) =>
  causa === null ? "Sin dato" : (CAUSAS_DE_LA_ANULACION[causa] ?? causa);

export const DECISIONES: Record<Decision, string> = { aprobada: "Aprobada", rechazada: "Rechazada" };

export const nombreDelDocumento = (tipo: TipoDeDocumento) => (tipo === "parte_diario" ? "parte" : "registro");

/** «parte del 09/09/2027» o «registro del semestre 1». */
export const documentoYPeriodo = ({ tipo, periodo }: Pick<PeriodoARemitir, "tipo" | "periodo">) =>
  tipo === "parte_diario" ? `parte del ${diaLegible(periodo)}` : `registro del semestre ${periodo}`;

const CAMPOS_RESERVADOS = { causas: "causas presuntas", medidas: "medidas adoptadas" } as const;

/** Qué salió «[reservado]», un renglón por suceso: «BEL-2027-0003: causas presuntas y medidas adoptadas». */
export function renglonesReservados(textos: readonly TextoReservado[]): string[] {
  const porSuceso = new Map<string, string[]>();
  for (const { numero, campo } of textos) {
    porSuceso.set(numero, [...(porSuceso.get(numero) ?? []), CAMPOS_RESERVADOS[campo]]);
  }
  return [...porSuceso].map(([numero, campos]) => `${numero}: ${campos.join(" y ")}`);
}

/** Cómo quedó la remisión después de un cambio. */
export function comoQuedo({ estado, cumplidaEn, vence }: RemisionDelPeriodo): string {
  switch (estado) {
    case "cumplida":
      return `La remisión quedó cumplida el ${fechaHora(cumplidaEn)}.`;
    case "cumplida_tarde":
      return `La remisión quedó cumplida con atraso, el ${fechaHora(cumplidaEn)}: vencía el ${fechaHora(vence)}.`;
    case "a_validar":
      return "La remisión quedó a validar: decide un Jefe de UP de la línea que no lo registró.";
    case "vencida":
      return `La remisión está vencida desde el ${fechaHora(vence)}.`;
    case "pendiente":
      return `La remisión sigue pendiente: vence el ${fechaHora(vence)}.`;
  }
}

// --- Lo que se revisa antes de mandar -------------------------------------------------------------------------------

/** `LARGO_MINIMO_DEL_FUNDAMENTO` del dominio: el fundamento de una decisión y el motivo de una anulación. */
export const LARGO_MINIMO = 20;
export const LARGO_MAXIMO = 2000;
/** `TAMANO_MAXIMO_DEL_ACUSE` de `aplicacion/documentosALaCnrt.ts`. */
export const ACUSE_MAXIMO = 700 * 1024;
export const TIPOS_DE_ACUSE = Object.keys(EXTENSIONES);

const limpias = (faltas: Record<string, string | false>): Faltas =>
  Object.fromEntries(Object.entries(faltas).filter((e): e is [string, string] => e[1] !== false));

export const faltasDeLaEmision = (corte: string) =>
  limpias({ corte: !instanteOficial(corte) && "Poné la fecha y la hora de corte" });

export function faltasDelEnvio(datos: DatosDelEnvio, hayQueLeer: boolean): Faltas {
  const { archivo } = datos;
  return limpias({
    enviadoEn: !instanteOficial(datos.enviadoEn) && "Poné la fecha y la hora en que se mandó",
    canal: !datos.canal && "Elegí por dónde se mandó",
    destinatario: !datos.destinatario.trim() && "Poné la dirección o la mesa de la CNRT a la que se mandó",
    constancia: !datos.constancia.trim() && "Poné el acuse, o el número de trámite o de nota",
    archivo:
      archivo !== null &&
      ((!TIPOS_DE_ACUSE.includes(archivo.type) && "Tiene que ser un PDF, un JPG o un PNG") ||
        (archivo.size === 0 && "El archivo está vacío") ||
        (archivo.size > ACUSE_MAXIMO && "Pesa más de 700 KB: achicalo o elegí otro")),
    leido: hayQueLeer && !datos.leido && "Leé todas las causas y las medidas del PDF antes de registrar el envío",
  });
}

const corto = (texto: string) => texto.trim().length < LARGO_MINIMO;

export const faltasDeLaDecision = (datos: { decision: string; fundamento: string }) =>
  limpias({
    decision: !datos.decision && "Elegí si aprobás o rechazás la hora declarada",
    fundamento:
      corto(datos.fundamento) && `Explicá qué prueba, o no, la hora declarada (al menos ${LARGO_MINIMO} caracteres)`,
  });

export const faltasDeLaAnulacion = (datos: { causa: string; motivo: string }) =>
  limpias({
    causa: !datos.causa && "Elegí por qué no vale",
    motivo: corto(datos.motivo) && `Explicá por qué el envío no vale (al menos ${LARGO_MINIMO} caracteres)`,
  });
