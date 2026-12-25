// Avisos que deriva el suceso y su difusión (T1-27; REQ-SUC-003 y REQ-SUC-025).
//
// La derivación (`dominio/derivacion.ts`) sale del suceso guardado: tipo, gravedad, terceros, víctimas, interrupción,
// conductor identificado, operador del expediente, hecho relevante sin descartar y la jurisdicción del ramal y km, que
// responde red ferroviaria por `ConsultasDeRed` (ADR 0009 §2) a la fecha del suceso. A los avisos a emergencias se les
// proponen los contactos de esa jurisdicción y a la guardia legal, los del ramal (REQ-SUC-023). Lo que no se puede
// saber del suceso guardado (personal herido, pérdida de carga) lo dice quien consulta o registra.
//
// Cada aviso enviado queda con destinatario, canal, hora y la huella SHA-256 del texto (el texto no se guarda), en una
// transacción que audita y publica `sucesos.aviso-registrado` para el boletín de novedades (BOL). SO-001 IV.3.1.3 y
// IV.3.1.4: un aviso fuera de la empresa que no va a una autoridad (operadores, aseguradoras) cita la validación de
// Seguridad Operacional de ese mismo texto, y ni la validación ni el aviso aceptan un texto con los datos personales
// reservados del suceso. Ningún evento lleva el destinatario, el texto ni su huella.
//
// Autorización por recurso (contrato 7.2.10.2): toda operación carga el suceso (por su id, o el del aviso) y llama
// `exigir`; el listado filtra el alcance en la consulta. Lo que no se ve responde 404.
import { auditar } from "@crm/auditoria";
import { enTransaccion, sql } from "@crm/db";
import { publicar } from "@crm/eventos";
import { tieneRol, type Usuario } from "@crm/identidad";
import { ErrorDeDominio, noEncontrado, nuevoId, prohibido } from "@crm/nucleo";
import { fechaCivilAR } from "@crm/plazos";
import type { JurisdiccionDeLaUbicacion } from "@crm/red-ferroviaria/contratos";
import { EVENTOS_DE_SUCESOS } from "../contratos.ts";
import type { TablasDeSucesos } from "../db/esquema.ts";
import {
  type Canal,
  contieneDatosReservados,
  esDestino,
  exigeValidacionDeDifusion,
  huellaDelTexto,
  TIPOS_DE_AVISO_REGISTRABLES,
  validarAviso,
} from "../dominio/avisos.ts";
import {
  type Ambito,
  DESTINOS,
  type Destino,
  derivaciones,
  type ItemDeAviso,
  type TipoDeAviso,
} from "../dominio/derivacion.ts";
import { contactosParaLaUbicacion, type TipoDeContacto } from "../dominio/emergencias.ts";
import type { DatosDePersona } from "../dominio/personas.ts";
import { auditado } from "../dominio/textosEnLaAuditoria.ts";
import {
  actorDe,
  ahoraDe,
  condicionDe,
  conservarDe,
  type Db,
  type DependenciasDelPlan,
  iso,
  limiteDeListado,
  type Trx,
} from "./comun.ts";
import { recursoDe, sucesoAutorizado } from "./delSuceso.ts";
import { type ContactoVisible, contactosDelRamal } from "./emergencias.ts";
import type { DependenciasDeSucesos } from "./sucesos.ts";

const AVISO = "Aviso";
const recursoDelAviso = (id: string) => `sucesos.aviso/${id}`;
const recursoDeLaValidacion = (id: string) => `sucesos.validacion-de-difusion/${id}`;

/** Lo que el suceso guardado no dice y quien deriva sabe por lo que encontró en el lugar. */
export type Circunstancias = { personalHerido?: boolean; perdidaCarga?: boolean };

export type NuevoAviso = {
  tipo: TipoDeAviso;
  destino: string;
  destinatario: string;
  canal: string;
  /** ISO 8601: cuándo salió el aviso. */
  enviadoEn: string;
  /** El texto enviado: no se guarda; queda su huella SHA-256 como constancia. */
  texto: string;
  /** La validación de Seguridad Operacional de este texto, si el destino la exige. */
  validacionId?: string | null;
  circunstancias?: Circunstancias;
};

export type NuevaValidacion = { destino: string; texto: string };

export type AvisoVisible = {
  id: string;
  sucesoId: string;
  tipo: TipoDeAviso;
  destino: string;
  ambito: Ambito;
  motivo: string;
  norma: string;
  obligatorio: boolean;
  jurisdiccion: string | null;
  destinatario: string;
  canal: string;
  enviadoEn: string;
  huella: string;
  validacionId: string | null;
  registradoPor: string;
  registradoEn: string;
};

export type AvisoListado = AvisoVisible & { numero: string; linea: string; ramal: string };

export type ValidacionVisible = {
  id: string;
  sucesoId: string;
  destino: string;
  huella: string;
  validadoPor: string;
  validadoEn: string;
};

/** Un aviso que corresponde, con los que ya se enviaron y los contactos propuestos. */
export type AvisoDerivado = ItemDeAviso & {
  nombre: string;
  ambito: Ambito;
  /** SO-001 IV.3.1.3: fuera de la empresa y no a una autoridad. */
  exigeValidacion: boolean;
  /** El hecho relevante lo comunica T1-73, no un aviso. */
  registrable: boolean;
  enviados: string[];
  contactos: ContactoVisible[];
};

export type DerivacionDelSuceso = {
  sucesoId: string;
  jurisdiccion: { provincia: string; departamento: string | null; municipio: string | null } | null;
  avisos: AvisoDerivado[];
  enviados: AvisoVisible[];
};

export type FiltroDeAvisos = { linea?: string; ramal?: string; despuesDe?: string; limite?: number };

// --- Lectura --------------------------------------------------------------------------------------------------------

const consultaDeAvisos = (db: Db | Trx) =>
  db
    .selectFrom("sucesos.avisos_del_suceso as a")
    .select([
      "a.id",
      "a.suceso_id",
      "a.tipo",
      "a.destino",
      "a.motivo",
      "a.norma",
      "a.obligatorio",
      "a.jurisdiccion",
      "a.destinatario",
      "a.canal",
      "a.enviado_en",
      "a.huella",
      "a.validacion_id",
      "a.registrado_por",
      "a.registrado_en",
    ]);

type FilaDeAviso = Awaited<ReturnType<ReturnType<typeof consultaDeAvisos>["executeTakeFirstOrThrow"]>>;

const avisoDe = (f: FilaDeAviso): AvisoVisible => ({
  id: f.id,
  sucesoId: f.suceso_id,
  tipo: f.tipo,
  destino: f.destino,
  ambito: esDestino(f.destino) ? DESTINOS[f.destino].ambito : "interno",
  motivo: f.motivo,
  norma: f.norma,
  obligatorio: f.obligatorio,
  jurisdiccion: f.jurisdiccion,
  destinatario: f.destinatario ?? "",
  canal: f.canal ?? "",
  enviadoEn: f.enviado_en ? iso(f.enviado_en) : "",
  huella: f.huella ?? "",
  validacionId: f.validacion_id,
  registradoPor: f.registrado_por,
  registradoEn: iso(f.registrado_en),
});

/** Lo que el suceso guardado aporta a la derivación. */
async function contextoDelSuceso(deps: DependenciasDeSucesos, db: Db | Trx, sucesoId: string) {
  const s = await db
    .selectFrom("sucesos.sucesos")
    .select([
      "clase",
      "categoria",
      "subtipo",
      "gravedad",
      "ramal",
      "km",
      "con_terceros",
      "victimas_fatales",
      "heridos_graves",
      "heridos_leves",
      "interrumpe",
      "motivos_de_hecho_relevante",
      "descarte_de_hecho_relevante",
      "hora_suceso",
    ])
    .where("id", "=", sucesoId)
    .executeTakeFirstOrThrow();
  // Solo si está el conductor (REQ-SUC-026), nunca su nombre ni legajo.
  const conductor = await db
    .selectFrom("sucesos.personas_del_suceso")
    .select("id")
    .where("suceso_id", "=", sucesoId)
    .where("rol", "=", "conductor")
    .executeTakeFirst();
  const expediente = await db
    .selectFrom("sucesos.expedientes_del_suceso")
    .select(["con_operador", "empresa_operadora"])
    .where("suceso_id", "=", sucesoId)
    .executeTakeFirst();
  const km = Number(s.km);
  const jurisdiccion = await deps.consultasDeRed.jurisdiccion(db, {
    ramal: s.ramal,
    km,
    fecha: fechaCivilAR(new Date(s.hora_suceso)),
  });
  return { s, km, conductor: Boolean(conductor), expediente, jurisdiccion };
}

const jurisdiccionPlana = (j: JurisdiccionDeLaUbicacion | null) =>
  j ? { provincia: j.provincia.codigo, departamento: j.departamento, municipio: j.municipio } : null;

/** SO-PE-001 V.1.2 y V.1.3: los avisos que corresponden al suceso, de su guardado y de las circunstancias. */
async function derivar(
  deps: DependenciasDeSucesos,
  db: Db | Trx,
  sucesoId: string,
  circunstancias: Circunstancias = {},
) {
  const { s, km, conductor, expediente, jurisdiccion } = await contextoDelSuceso(deps, db, sucesoId);
  const items = derivaciones({
    clase: s.clase,
    categoria: s.categoria,
    subtipo: s.subtipo,
    gravedad: s.gravedad,
    ubicacion: { ramal: s.ramal, km },
    jurisdiccion: jurisdiccion
      ? {
          provincia: jurisdiccion.provincia.nombre,
          departamento: jurisdiccion.departamento,
          municipio: jurisdiccion.municipio,
        }
      : null,
    conTerceros: s.con_terceros,
    victimas: { fatales: s.victimas_fatales, heridosGraves: s.heridos_graves, heridosLeves: s.heridos_leves },
    personalHerido: circunstancias.personalHerido === true,
    perdidaCarga: circunstancias.perdidaCarga === true,
    interrumpe: s.interrumpe,
    operador: expediente?.con_operador ? { id: expediente.empresa_operadora ?? "operador" } : null,
    conductorIdentificado: conductor,
    // El tren de pasajeros y su convenio los registra T1-32 (REQ-SUC-028).
    trenDePasajeros: null,
    // Contrato 24.3.1: hasta que alguien lo descarta con fundamento.
    hechoRelevante: s.motivos_de_hecho_relevante.length > 0 && !s.descarte_de_hecho_relevante,
  });
  return { items, jurisdiccion: jurisdiccionPlana(jurisdiccion), km };
}

/** Destinos de la derivación que tienen contactos cargados en el ramal (REQ-SUC-023). */
const CONTACTO_DEL_DESTINO: Partial<Record<Destino, TipoDeContacto>> = {
  policia: "policia",
  bomberos: "bomberos",
  emergencias_medicas: "emergencias_medicas",
  defensa_civil: "defensa_civil",
  gpl: "guardia_legal",
};

/** Los avisos que corresponden al suceso, los enviados y los contactos de su jurisdicción para cada uno. */
export async function avisosDelSuceso(
  deps: DependenciasDeSucesos,
  usuario: Usuario,
  sucesoId: string,
  circunstancias: Circunstancias = {},
): Promise<DerivacionDelSuceso> {
  const suceso = await sucesoAutorizado(deps.db, usuario, "leer", sucesoId);
  const { items, jurisdiccion } = await derivar(deps, deps.db, sucesoId, circunstancias);
  const enviados = (
    await consultaDeAvisos(deps.db)
      .where("a.suceso_id", "=", sucesoId)
      .orderBy("a.enviado_en")
      .orderBy("a.id")
      .execute()
  ).map(avisoDe);
  const contactos = contactosParaLaUbicacion(
    await contactosDelRamal(deps.db, { empresa: suceso.empresa_id, linea: suceso.linea, ramal: suceso.ramal }),
    jurisdiccion,
  );
  const todos = [...contactos.emergencias, ...contactos.guardiaLegal];
  return {
    sucesoId,
    jurisdiccion,
    avisos: items.map((item) => {
      const tipoDeContacto = CONTACTO_DEL_DESTINO[item.destino];
      return {
        ...item,
        nombre: DESTINOS[item.destino].nombre,
        ambito: DESTINOS[item.destino].ambito,
        exigeValidacion: exigeValidacionDeDifusion(item.destino),
        registrable: TIPOS_DE_AVISO_REGISTRABLES.includes(item.tipo),
        enviados: enviados.filter((a) => a.tipo === item.tipo && a.destino === item.destino).map((a) => a.id),
        contactos: tipoDeContacto ? todos.filter((c) => c.tipo === tipoDeContacto) : [],
      };
    }),
    enviados,
  };
}

/** Un aviso por su id, si el usuario ve su suceso; si no, 404 con el id del aviso. */
export async function leerAviso(deps: DependenciasDelPlan, usuario: Usuario, avisoId: string): Promise<AvisoVisible> {
  const fila = await consultaDeAvisos(deps.db).where("a.id", "=", avisoId).executeTakeFirst();
  if (!fila) throw noEncontrado(AVISO, avisoId);
  await sucesoAutorizado(deps.db, usuario, "leer", fila.suceso_id, { tipo: AVISO, id: avisoId });
  return avisoDe(fila);
}

/** Los avisos que el usuario puede ver, de todos sus sucesos: el alcance se filtra en la consulta. */
export async function listarAvisos(
  deps: DependenciasDelPlan,
  usuario: Usuario,
  filtro: FiltroDeAvisos = {},
): Promise<{ avisos: AvisoListado[]; siguiente: string | null }> {
  const limite = limiteDeListado(filtro.limite);
  let consulta = consultaDeAvisos(deps.db)
    .innerJoin("sucesos.sucesos as s", "s.id", "a.suceso_id")
    .select(["s.numero", "s.linea", "s.ramal"])
    .where(condicionDe(usuario, "leer", "s", { ramal: true }))
    .orderBy("a.id")
    .limit(limite + 1);
  if (filtro.linea) consulta = consulta.where("s.linea", "=", filtro.linea);
  if (filtro.ramal) consulta = consulta.where("s.ramal", "=", filtro.ramal);
  if (filtro.despuesDe) consulta = consulta.where("a.id", ">", filtro.despuesDe);
  const filas = await consulta.execute();
  const pagina = filas.slice(0, limite);
  return {
    avisos: pagina.map((f) => ({ ...avisoDe(f), numero: f.numero, linea: f.linea, ramal: f.ramal })),
    siguiente: filas.length > limite ? (pagina.at(-1)?.id ?? null) : null,
  };
}

// --- Escritura ------------------------------------------------------------------------------------------------------

/**
 * Los datos personales reservados del suceso (Ley 25.326): nombre, documento y legajo de las personas del suceso y de
 * los agentes con pedido de informe. Solo para comparar con el texto que sale: nunca se devuelven ni se auditan.
 */
/** Los datos personales reservados del suceso que ningún texto saliente lleva (Ley 25.326; también T1-172). */
export async function datosReservados(trx: Trx, sucesoId: string): Promise<(string | null)[]> {
  return (await datosReservadosDe(trx, [sucesoId])).get(sucesoId) ?? [];
}

/** Lo mismo para varios sucesos a la vez, por el id de cada uno. */
export async function datosReservadosDe(trx: Trx, sucesoIds: readonly string[]) {
  const datos = new Map<string, (string | null)[]>();
  for (const [id, personas] of await personasReservadasDe(trx, sucesoIds)) {
    datos.set(
      id,
      personas.flatMap((p) => [p.nombre, p.documento, p.legajo, p.contacto, p.domicilio].map((d) => d ?? null)),
    );
  }
  return datos;
}

/** Las personas de cada suceso y los agentes de sus pedidos de informe (T1-72: los textos del registro semestral). */
export async function personasReservadasDe(trx: Trx, sucesoIds: readonly string[]) {
  const deCada = new Map<string, DatosDePersona[]>();
  // Un solo parámetro, sean cuantos sean: un registro no tiene tope de sucesos y la base admite 65.535 parámetros.
  const deLosSucesos = sql<boolean>`suceso_id = any(${[...sucesoIds]}::text[])`;
  const personas = await trx
    .selectFrom("sucesos.personas_del_suceso")
    .select(["suceso_id", "nombre", "documento", "legajo", "contacto", "domicilio"])
    .where(deLosSucesos)
    .execute();
  const agentes = await trx
    .selectFrom("sucesos.pedidos_de_informe_reservados")
    .select(["suceso_id", "agente_nombre", "agente_legajo"])
    .where(deLosSucesos)
    .execute();
  const agregar = (id: string, persona: DatosDePersona) => {
    const previas = deCada.get(id);
    if (previas) previas.push(persona);
    else deCada.set(id, [persona]);
  };
  for (const { suceso_id, ...persona } of personas) agregar(suceso_id, persona);
  for (const a of agentes) agregar(a.suceso_id, { nombre: a.agente_nombre, legajo: a.agente_legajo });
  return deCada;
}

/** SO-001 IV.3.1.4: los datos de terceros y empleados lesionados no salen a quien no es autoridad. */
export async function exigirSinDatosReservados(trx: Trx, sucesoId: string, texto: string) {
  if (contieneDatosReservados(texto, await datosReservados(trx, sucesoId))) throw textoConDatosReservados();
}

/** 422: el texto lleva un dato personal reservado del suceso (Ley 25.326; SO-001 IV.3.1.4). */
export const textoConDatosReservados = () =>
  new ErrorDeDominio({
    codigo: "datos-reservados",
    titulo: "El texto lleva datos personales reservados",
    detalle:
      "Los datos de terceros, víctimas y personal (Ley 25.326) solo se dan a funcionarios públicos o representantes autorizados: sacalos del texto",
    errores: [{ campo: "texto", mensaje: "Contiene un nombre, documento, legajo o contacto reservado del suceso" }],
  });

const destinoDesconocido = (destino: string) =>
  new ErrorDeDominio({
    codigo: "destino-desconocido",
    titulo: "El destino no es uno de la derivación",
    errores: [{ campo: "destino", mensaje: `«${destino}» no es un destino de la derivación (SO-PE-001 V.1.3)` }],
  });

/**
 * SO-001 IV.3.1.3 y IV.3.1.4: Seguridad Operacional valida el texto de una comunicación externa que no va a una
 * autoridad. Mientras no haya roles funcionales (ADR 0013, Propuesta) la valida un usuario con rol `concesionario` de
 * la empresa del suceso; la validación queda auditada y el aviso la cita por su id.
 */
export async function validarDifusion(
  deps: DependenciasDelPlan,
  usuario: Usuario,
  sucesoId: string,
  entrada: NuevaValidacion,
): Promise<ValidacionVisible> {
  return enTransaccion(deps.db, async (trx) => {
    const suceso = await sucesoAutorizado(trx, usuario, "escribir", sucesoId);
    if (!tieneRol(usuario, "concesionario") || usuario.empresa !== suceso.empresa_id) {
      throw prohibido("La difusión la valida Seguridad Operacional de la concesionaria del suceso (SO-001 IV.3.1.3)");
    }
    if (!esDestino(entrada.destino)) throw destinoDesconocido(entrada.destino);
    if (!exigeValidacionDeDifusion(entrada.destino)) {
      throw new ErrorDeDominio({
        codigo: "validacion-innecesaria",
        titulo: "Ese destino no necesita la validación de Seguridad Operacional",
        errores: [
          { campo: "destino", mensaje: "Las áreas internas y las autoridades reciben el aviso sin validación previa" },
        ],
      });
    }
    if (!entrada.texto?.trim()) {
      throw new ErrorDeDominio({
        codigo: "validacion-invalida",
        titulo: "Falta el texto a validar",
        errores: [{ campo: "texto", mensaje: "Falta el texto a validar" }],
      });
    }
    await exigirSinDatosReservados(trx, sucesoId, entrada.texto);
    const id = nuevoId("vdi");
    const ahora = ahoraDe(deps);
    const fila = await trx
      .insertInto("sucesos.validaciones_de_difusion")
      .values({
        id,
        suceso_id: sucesoId,
        destino: entrada.destino,
        huella: huellaDelTexto(entrada.texto),
        validado_por: actorDe(usuario),
        validado_en: ahora,
        conservar_hasta: conservarDe(deps),
      })
      .returning(["validado_en"])
      .executeTakeFirstOrThrow();
    const validacion: ValidacionVisible = {
      id,
      sucesoId,
      destino: entrada.destino,
      huella: huellaDelTexto(entrada.texto),
      validadoPor: actorDe(usuario),
      validadoEn: iso(fila.validado_en),
    };
    await auditar<TablasDeSucesos>(trx, {
      actor: actorDe(usuario),
      accion: "validar",
      recurso: recursoDeLaValidacion(id),
      despues: auditado("validacionDeDifusion", validacion),
    });
    await publicar(trx, {
      ...EVENTOS_DE_SUCESOS.difusionValidada,
      datos: { ...recursoDe(suceso), validacionId: id, destino: entrada.destino, validadaEn: validacion.validadoEn },
    });
    return validacion;
  });
}

/** La validación que cita el aviso: del mismo suceso, para ese destino y ese mismo texto. */
async function exigirValidacion(
  trx: Trx,
  sucesoId: string,
  destino: Destino,
  huella: string,
  validacionId?: string | null,
) {
  const sinValidar = (mensaje: string) =>
    new ErrorDeDominio({
      codigo: "difusion-sin-validar",
      titulo: "Falta la validación de Seguridad Operacional",
      detalle:
        "Una comunicación externa que no va a una autoridad sale validada por Seguridad Operacional (SO-001 IV.3.1.3)",
      errores: [{ campo: "validacionId", mensaje }],
    });
  if (!validacionId) throw sinValidar("Validá el texto antes de enviarlo");
  const validacion = await trx
    .selectFrom("sucesos.validaciones_de_difusion")
    .select(["destino", "huella"])
    .where("id", "=", validacionId)
    .where("suceso_id", "=", sucesoId)
    .executeTakeFirst();
  if (!validacion) throw sinValidar("La validación no existe o es de otro suceso");
  if (validacion.destino !== destino) throw sinValidar("La validación es para otro destino");
  if (validacion.huella !== huella) throw sinValidar("El texto no es el que se validó");
}

/**
 * Registra un aviso enviado (SO-PE-001 V.1.3 y V.2): destinatario, canal, hora y la huella del texto. Tiene que ser uno
 * de los que deriva el suceso; el hecho relevante lo comunica T1-73. Publica `sucesos.aviso-registrado`.
 */
export async function registrarAviso(
  deps: DependenciasDeSucesos,
  usuario: Usuario,
  sucesoId: string,
  entrada: NuevoAviso,
): Promise<AvisoVisible> {
  return enTransaccion(deps.db, async (trx) => {
    const suceso = await sucesoAutorizado(trx, usuario, "escribir", sucesoId);
    if (!esDestino(entrada.destino)) throw destinoDesconocido(entrada.destino);
    const destino = entrada.destino;
    if (!TIPOS_DE_AVISO_REGISTRABLES.includes(entrada.tipo)) {
      throw new ErrorDeDominio({
        codigo: "aviso-no-registrable",
        titulo: "El hecho relevante no se registra como aviso",
        detalle:
          "La comunicación al Concedente y a la CNRT, con su texto y constancia, es la del hecho relevante (contrato 24.3.1)",
        errores: [{ campo: "tipo", mensaje: "Registrala como comunicación del hecho relevante" }],
      });
    }
    const { items } = await derivar(deps, trx, sucesoId, entrada.circunstancias);
    const item = items.find((i) => i.tipo === entrada.tipo && i.destino === destino);
    if (!item) {
      throw new ErrorDeDominio({
        codigo: "aviso-no-derivado",
        titulo: "El suceso no deriva ese aviso",
        detalle:
          "La derivación sale del tipo, la gravedad, la jurisdicción y las circunstancias del suceso (SO-PE-001 V.1.3)",
        errores: [{ campo: "destino", mensaje: `El suceso no deriva el aviso «${entrada.tipo}» a «${destino}»` }],
      });
    }
    const { hora_suceso } = await trx
      .selectFrom("sucesos.sucesos")
      .select("hora_suceso")
      .where("id", "=", sucesoId)
      .executeTakeFirstOrThrow();
    const enviadoEn = new Date(entrada.enviadoEn);
    validarAviso(
      { destinatario: entrada.destinatario, canal: entrada.canal, enviadoEn, texto: entrada.texto },
      { horaSuceso: new Date(hora_suceso), ahora: ahoraDe(deps) },
    );
    const huella = huellaDelTexto(entrada.texto);
    const validar = exigeValidacionDeDifusion(destino);
    if (validar) {
      await exigirSinDatosReservados(trx, sucesoId, entrada.texto);
      await exigirValidacion(trx, sucesoId, destino, huella, entrada.validacionId);
    }
    const id = nuevoId("avi");
    await trx
      .insertInto("sucesos.avisos_del_suceso")
      .values({
        id,
        suceso_id: sucesoId,
        tipo: item.tipo,
        destino,
        motivo: item.motivo,
        norma: item.norma,
        obligatorio: item.obligatorio,
        jurisdiccion: item.jurisdiccion,
        destinatario: entrada.destinatario.trim(),
        canal: entrada.canal,
        enviado_en: enviadoEn,
        huella,
        validacion_id: validar ? (entrada.validacionId ?? null) : null,
        conservar_hasta: conservarDe(deps),
        registrado_por: actorDe(usuario),
      })
      .execute();
    const aviso = avisoDe(await consultaDeAvisos(trx).where("a.id", "=", id).executeTakeFirstOrThrow());
    await auditar<TablasDeSucesos>(trx, {
      actor: actorDe(usuario),
      accion: "crear",
      recurso: recursoDelAviso(id),
      despues: auditado("aviso", aviso),
    });
    await publicar(trx, {
      ...EVENTOS_DE_SUCESOS.avisoRegistrado,
      datos: {
        ...recursoDe(suceso),
        avisoId: id,
        tipo: item.tipo,
        destino,
        ambito: DESTINOS[destino].ambito,
        canal: entrada.canal as Canal,
        enviadoEn: aviso.enviadoEn,
        obligatorio: item.obligatorio,
        validado: aviso.validacionId !== null,
      },
    });
    return aviso;
  });
}
