// Lleva cada caso a las rutas de `@crm/sucesos` (T1-375), en el orden en que lo haría una persona. Antes de cada paso
// mira qué está hecho: repetir la carga no duplica nada y una carga cortada se completa. Las horas que pone el
// sistema (la comunicación, la firma, la presentación, el cierre) son las reales: ninguna regla se esquiva.
import { isDeepStrictEqual } from "node:util";
import { type Reloj, relojDelSistema } from "@crm/nucleo";
import type { Caso, NombreDeUsuario } from "./casos.ts";
import { claveDelTexto, correo, texto } from "./ficticios.ts";
import { type Pedido, type Pedir, USUARIOS } from "./montaje.ts";
import { crearPdf } from "./pdf.ts";

/** Una ruta rechazó un pedido de la carga. */
export class ErrorDeCarga extends Error {
  readonly estado: number;
  constructor({ metodo, url, usuario }: Pedido, estado: number, cuerpo: unknown) {
    super(`${metodo} ${url} como ${usuario}: ${estado} ${JSON.stringify(cuerpo)}`);
    this.name = "ErrorDeCarga";
    this.estado = estado;
  }
}

type RelojDelSuceso = {
  clave: string;
  vence: string;
  cumplidoEn: string | null;
  descartadoEn?: string | null;
};
export type Suceso = {
  id: string;
  linea: string;
  estado: string;
  gravedad: string;
  version: number;
  registradoPor: string;
  horaConocimiento: string;
  otrosDatos: string | null;
  inicioTrabajos: string | null;
  normalizadoEn: string | null;
  motivosDeHechoRelevante: string[];
  relojes: RelojDelSuceso[];
};

export function crearCliente(pedir: Pedir) {
  async function enviar<T>(pedido: Pedido): Promise<T> {
    const { estado, cuerpo } = await pedir(pedido);
    if (estado < 200 || estado > 299) throw new ErrorDeCarga(pedido, estado, cuerpo);
    return cuerpo as T;
  }
  return {
    leer: <T>(usuario: NombreDeUsuario, url: string) => enviar<T>({ usuario, metodo: "GET", url }),
    /** `null` si el recurso todavía no existe. */
    async buscar<T>(usuario: NombreDeUsuario, url: string): Promise<T | null> {
      const { estado, cuerpo } = await pedir({ usuario, metodo: "GET", url });
      if (estado === 404) return null;
      if (estado !== 200) throw new ErrorDeCarga({ usuario, metodo: "GET", url }, estado, cuerpo);
      return cuerpo as T;
    },
    hacer: <T>(usuario: NombreDeUsuario, url: string, cuerpo: object) =>
      enviar<T>({ usuario, metodo: "POST", url, cuerpo }),
  };
}
export type Cliente = ReturnType<typeof crearCliente>;

/** Todos los sucesos que hay en la base: el concesionario ve los de todas las empresas. */
export async function listarSucesos(cliente: Cliente): Promise<Suceso[]> {
  const todos: Suceso[] = [];
  let cursor: string | null = null;
  do {
    const pagina: { sucesos: Suceso[]; siguiente: string | null } = await cliente.leer(
      "concesionario",
      `/sucesos?limite=200${cursor ? `&despuesDe=${cursor}` : ""}`,
    );
    todos.push(...pagina.sucesos);
    cursor = pagina.siguiente;
  } while (cursor);
  return todos;
}

/** La clave con la que se cargó un suceso, o `null` si lo registró una persona. */
export const claveDe = (suceso: Pick<Suceso, "otrosDatos">): string | null => claveDelTexto(suceso.otrosDatos);

/**
 * Qué suceso de la base es cada caso, por la clave del caso. La clave de «Otra información útil» no alcanza, porque
 * cualquiera la puede editar: también se lo reconoce por quién lo registró y la hora en que se lo conoció, que ningún
 * otro caso repite (cargar.test.ts). Primero los que coinciden en todo, para no confundir dos con la misma clave.
 */
export function reconocer(casos: readonly Caso[], sucesos: readonly Suceso[]): Map<string, string> {
  const mismaClave = (caso: Caso, suceso: Suceso) => claveDe(suceso) === caso.clave;
  const mismaAlta = (caso: Caso, suceso: Suceso) =>
    suceso.registradoPor === `usuario:${USUARIOS[caso.registra].id}` &&
    Date.parse(suceso.horaConocimiento) === Date.parse(caso.alta.horaConocimiento);
  const reconocidos = new Map<string, string>();
  const libres = new Set(sucesos);
  for (const coincide of [
    (caso: Caso, suceso: Suceso) => mismaClave(caso, suceso) && mismaAlta(caso, suceso),
    mismaAlta,
    mismaClave,
  ]) {
    for (const caso of casos) {
      if (reconocidos.has(caso.clave)) continue;
      const suceso = [...libres].find((s) => coincide(caso, s));
      if (!suceso) continue;
      reconocidos.set(caso.clave, suceso.id);
      libres.delete(suceso);
    }
  }
  return reconocidos;
}

export type SucesoDeLaCarga = Suceso & {
  km: number;
  /** Sigue como lo registró la carga: a uno que cambió una persona no se le agrega nada que sale a otros. */
  sinCambios: boolean;
};

/**
 * Todos los datos del alta que devuelve la API: ninguna ruta de la carga los cambia después. Faltan el conductor y el
 * jefe de tren, que son reservados y no vienen con el suceso: si una persona corrigió solo eso, acá no se ve.
 */
const DEL_ALTA = [
  ...["linea", "ramal", "km", "horaSuceso", "horaConocimiento", "clase", "categoria", "subtipo", "gravedad"],
  ...["victimas", "conTerceros", "noConformidad", "interrumpe", "afectaViaPrincipal", "marcas", "tren", "locomotora"],
  ...["origen", "destino", "magnitud", "danosViaM", "clima", "accesoVehicular", "otrosDatos", "noAplica"],
] as const;

/**
 * Lo que las rutas de después le cambian al suceso, como lo deja `cargarCaso` cuando termina. Se compara recién ahí
 * (cargar.ts): una carga cortada ya se completó, y no parece que lo cambió una persona.
 */
const comoLoDeja = ({ informar, inicioTrabajos, normalizacion, investigacion, aprueba }: Caso) => {
  const abierto = normalizacion ? "normalizado" : informar ? "informado" : "registrado";
  return {
    estado: investigacion && aprueba ? "cerrado" : abierto,
    inicioTrabajos: inicioTrabajos ?? null,
    normalizadoEn: normalizacion?.normalizadoEn ?? null,
  };
};

/** Lo que el alta no manda, la API lo devuelve como `null`, `false` o una lista vacía. */
const sinVacio = (valor: unknown) => (Array.isArray(valor) && valor.length === 0 ? null : valor || null);

export function sucesosDeLaCarga(casos: readonly Caso[], sucesos: readonly Suceso[]): Map<string, SucesoDeLaCarga> {
  const porId = new Map(sucesos.map((s) => [s.id, s as Suceso & Record<string, unknown> & { km: number }]));
  const reconocidos = reconocer(casos, sucesos);
  return new Map(
    casos.flatMap((caso) => {
      const { clave, registra, alta } = caso;
      const suceso = porId.get(reconocidos.get(clave) ?? "");
      if (!suceso) return [];
      const sinCambios =
        suceso.registradoPor === `usuario:${USUARIOS[registra].id}` &&
        Object.entries(comoLoDeja(caso)).every(([campo, valor]) => suceso[campo] === valor) &&
        DEL_ALTA.every((campo) => isDeepStrictEqual(sinVacio(suceso[campo]), sinVacio(alta[campo])));
      return [[clave, { ...suceso, sinCambios }] as const];
    }),
  );
}

/** Registra el caso, o completa lo que le falte si ya estaba. Devuelve si lo registró. */
export async function cargarCaso(
  cliente: Cliente,
  caso: Caso,
  idExistente: string | undefined,
  reloj: Reloj = relojDelSistema,
): Promise<boolean> {
  const quien = caso.registra;
  const id = idExistente ?? (await cliente.hacer<{ id: string }>(quien, "/sucesos", caso.alta)).id;
  const url = `/sucesos/${id}`;
  const leer = () => cliente.leer<Suceso>(quien, url);

  let suceso = await leer();
  if (caso.informar && suceso.estado === "registrado") {
    await cliente.hacer(quien, `${url}/informar`, { version: suceso.version });
    suceso = await leer();
  }
  if (caso.inicioTrabajos && !suceso.inicioTrabajos) {
    await cliente.hacer(quien, `${url}/inicio-de-trabajos`, {
      inicioTrabajos: caso.inicioTrabajos,
      version: suceso.version,
    });
    suceso = await leer();
  }
  if (caso.normalizacion && !suceso.normalizadoEn) {
    await cliente.hacer(quien, `${url}/normalizacion`, { ...caso.normalizacion, version: suceso.version });
    suceso = await leer();
  }
  await resolverHechoRelevante(cliente, caso, suceso, reloj);
  await cargarPersonas(cliente, caso, url);
  await cargarEvidencias(cliente, caso, url);
  await cargarExpediente(cliente, caso, url);
  await investigarYCerrar(cliente, caso, url);
  return idExistente === undefined;
}

/** Contrato 24.3.1: se comunica al concedente y a la CNRT, o se descarta con fundamento. */
async function resolverHechoRelevante(cliente: Cliente, caso: Caso, suceso: Suceso, reloj: Reloj): Promise<void> {
  const quien = caso.registra;
  const relevante = suceso.motivosDeHechoRelevante.length > 0;
  if (relevante && typeof caso.hechoRelevante === "object") {
    const reloj = suceso.relojes.find((r) => r.clave === "hecho_relevante");
    if (reloj?.descartadoEn) return;
    await cliente.hacer(quien, `/sucesos/${suceso.id}/hecho-relevante/descarte`, {
      fundamento: caso.hechoRelevante.descartar,
      version: suceso.version,
    });
    return;
  }
  const tipos = [
    ...(relevante && caso.hechoRelevante === "comunicar" ? ["hecho_relevante"] : []),
    ...(caso.comunicarArrollamiento ? ["arrollamiento"] : []),
  ];
  if (!tipos.length) return;
  const { comunicaciones } = await cliente.leer<{
    comunicaciones: { tipo: string; huella: string; enviada: boolean; destinos: { destino: string }[] }[];
  }>(quien, `/sucesos/${suceso.id}/comunicaciones`);
  for (const tipo of tipos) {
    const comunicacion = comunicaciones.find((c) => c.tipo === tipo);
    if (!comunicacion) throw new Error(`El suceso ${caso.clave} no tiene la comunicación ${tipo}`);
    if (comunicacion.enviada) continue;
    await cliente.hacer(quien, `/sucesos/${suceso.id}/comunicaciones`, {
      tipo,
      huella: comunicacion.huella,
      canal: "correo_electronico",
      enviadaEn: reloj.ahora().toISOString(),
      envios: comunicacion.destinos.map(({ destino }) => ({
        destino,
        destinatario: correo(destino.replaceAll("_", "-")),
        constancia: texto("acuse de recibo inventado"),
      })),
    });
  }
}

async function cargarPersonas(cliente: Cliente, caso: Caso, url: string): Promise<void> {
  if (!caso.personas?.length) return;
  const cantidad = await cliente.leer<{ testigos: number; victimas: number }>(
    caso.registra,
    `${url}/personas/cantidad`,
  );
  // Los datos no se pueden leer (son reservados): se saltean tantas personas de cada rol como ya haya.
  const yaCargadas = { testigo: cantidad.testigos, victima: cantidad.victimas };
  for (const persona of caso.personas) {
    if (yaCargadas[persona.rol] > 0) yaCargadas[persona.rol] -= 1;
    else await cliente.hacer(caso.registra, `${url}/personas`, persona);
  }
}

async function cargarEvidencias(cliente: Cliente, caso: Caso, url: string): Promise<void> {
  if (!caso.evidencias?.length) return;
  const { evidencias } = await cliente.leer<{ evidencias: { nombreDeArchivo: string | null }[] }>(
    caso.registra,
    `${url}/evidencias?limite=200`,
  );
  for (const { nombre, descripcion, capturadaEn, contenido } of caso.evidencias) {
    if (evidencias.some((e) => e.nombreDeArchivo === nombre)) continue;
    await cliente.hacer(caso.registra, `${url}/evidencias`, {
      archivo: { tipo: "application/pdf", contenido: crearPdf(`${contenido}.`).toString("base64") },
      capturadaEn,
      origenDeCaptura: "declarada",
      nombreDeArchivo: nombre,
      descripcion,
    });
  }
}

type Expediente = {
  version: number;
  presentadoEn: string | null;
  documentos: { id: string; tipo: string; version: number; registradoPor: string; firmas: { firmante: string }[] }[];
};

export async function cargarExpediente(cliente: Cliente, caso: Caso, url: string): Promise<void> {
  if (!caso.expediente) return;
  const quien = caso.registra;
  let expediente = await cliente.buscar<Expediente>(quien, `${url}/expediente`);
  if (!expediente) {
    await cliente.hacer(quien, `${url}/expediente`, caso.expediente.abrir);
    expediente = await cliente.leer<Expediente>(quien, `${url}/expediente`);
  }
  for (const { tipo, contenido, firmas = [] } of caso.expediente.documentos) {
    const documento =
      expediente.documentos.find((d) => d.tipo === tipo) ??
      (await cliente.hacer<Expediente["documentos"][number]>(quien, `${url}/expediente/documentos`, {
        tipo,
        contenido,
      }));
    // Una versión nueva es la corrección de una persona, y otra firma en el alta es de una persona: firmarlo es cosa de ella.
    if (documento.version > 1 || documento.registradoPor !== `usuario:${USUARIOS[quien].id}`) continue;
    for (const { usuario, firmante } of firmas) {
      if (documento.firmas.some((f) => f.firmante === firmante)) continue;
      await cliente.hacer(usuario, `/sucesos/documentos/${documento.id}/firmas`, {
        firmante,
        version: documento.version,
      });
    }
  }
  if (caso.cierreDelCruce) {
    const paso = await cliente.leer<{ cierre: object | null }>(quien, `${url}/paso-a-nivel`);
    if (!paso.cierre) await cliente.hacer(quien, `${url}/paso-a-nivel/cierre`, { cerradoEn: caso.cierreDelCruce });
  }
  if (caso.aprueba && !expediente.presentadoEn) {
    await cliente.hacer(caso.aprueba, `${url}/expediente/presentar`, { version: expediente.version });
  }
}

async function investigarYCerrar(cliente: Cliente, caso: Caso, url: string): Promise<void> {
  if (!caso.investigacion) return;
  const quien = caso.registra;
  const { medidas, ...informe } = caso.investigacion;
  type Informe = { id: string; version: number; firmado: boolean };
  const registrado =
    (await cliente.buscar<Informe>(quien, `${url}/investigacion`)) ??
    (await cliente.hacer<Informe>(quien, `${url}/investigacion`, informe));
  const { medidas: hechas } = await cliente.leer<{ medidas: { descripcion: string }[] }>(quien, `${url}/medidas`);
  for (const medida of medidas) {
    if (!hechas.some((m) => m.descripcion === medida.descripcion)) {
      await cliente.hacer(quien, `${url}/medidas`, medida);
    }
  }
  if (!caso.aprueba) return;
  if (!registrado.firmado) {
    await cliente.hacer(caso.aprueba, `/sucesos/investigaciones/${registrado.id}/firma`, {
      version: registrado.version,
    });
  }
  const suceso = await cliente.leer<Suceso>(quien, url);
  if (suceso.estado !== "cerrado") {
    await cliente.hacer(caso.aprueba, `${url}/cierre`, { version: suceso.version });
  }
}
