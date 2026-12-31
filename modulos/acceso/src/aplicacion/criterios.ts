// Casos de uso de los criterios de asignación de ventanas (REQ-ACC-009; contrato 7.2.3.3, 7.2.10.1 y 7.2.10.2; técnico
// 5.4.1.4): versiones que se cargan en borrador y se publican para todos los operadores en un mismo instante. Lo publicado
// lo lee cualquier usuario autenticado. Un borrador, solo un concesionario de la empresa concesionaria con la empresa en
// su alcance; cada lectura de un borrador y cada intento rechazado se auditan.
//
// Un rechazo se audita en su propia transacción, que se confirma antes de responder el 404 o el 403: por eso estas
// lecturas reciben la conexión (`deps.db`) y no una transacción que el error revertiría.
import { randomBytes } from "node:crypto";
import { auditar, auditarConsulta } from "@crm/auditoria";
import { enTransaccion, sql } from "@crm/db";
import { publicar } from "@crm/eventos";
import { exigir, filtroDeAlcance, puede, type Usuario } from "@crm/identidad";
import { conflicto, noEncontrado, nuevoId, prohibido } from "@crm/nucleo";
import { EVENTOS_DE_ACCESO } from "../contratos.ts";
import type { TablasDeAcceso } from "../db/esquema.ts";
import { BYTES_DE_LA_SAL } from "../dominio/compromisoDeHuellas.ts";
import { conservarHasta } from "../dominio/conservacion.ts";
import {
  type DatosDeCriterios,
  type EstadoDeCriterios,
  erroresDeCriterios,
  esConcesionario,
  FACTORES,
  motivoParaNoPublicar,
  puedeGestionarCriterios,
} from "../dominio/criterios.ts";
import { borradorAuditado, publicacionAuditada } from "../dominio/criteriosEnLaAuditoria.ts";
import { exigirSinErrores } from "../dominio/operadores.ts";
import { actorDe } from "../dominio/separacion.ts";
import {
  ahora,
  alcanceDeLectura,
  bloquearAltasDeOperadores,
  comoTexto,
  condicionDeAlcance,
  type Db,
  type DependenciasDeAcceso,
  esDuplicado,
  iso,
  isoOpcional,
  limiteDeListado,
  type Trx,
} from "./comun.ts";
import { condicionDeAlcanceDeVersiones } from "./versiones.ts";

export type Criterios = {
  id: string;
  empresaId: string;
  numero: number;
  estado: EstadoDeCriterios;
  factores: DatosDeCriterios["factores"];
  cambios: string | null;
  /** Desde cuándo está disponible para todos; `null` si es un borrador. */
  publicadaEn: string | null;
  /** Quién la publicó y quién la cargó: solo para el concesionario de la concesionaria (Ley 25.326, art. 4). */
  publicadaPor: string | null;
  registradoPor: string | null;
  registradoEn: string;
  conservarHasta: string;
};

/** Constancia de que la publicación quedó disponible para un operador registrado (contrato 7.2.10.1). */
export type ConstanciaDeCriterios = { operadorEmpresaId: string; linea: string; publicadaEn: string };

export type CriteriosConConstancias = Criterios & { constancias: ConstanciaDeCriterios[] };

const TIPO = "Versión de los criterios de asignación";
const RECURSO = "acceso.criterios-de-asignacion";
const recursoDe = (empresa: string, id?: string) => ({ tipo: TIPO, empresa, ...(id === undefined ? {} : { id }) });

/** La vigente es la última publicada: el reemplazo se calcula y no toca la fila ya publicada. */
const ESTADO = sql<EstadoDeCriterios>`case
  when c.publicada_en is null then 'borrador'
  when c.publicada_en = (select max(u.publicada_en) from acceso.criterios u where u.empresa_id = c.empresa_id)
    then 'vigente'
  else 'reemplazada' end`;

const consultaDeCriterios = (db: Db | Trx) =>
  db
    .selectFrom("acceso.criterios as c")
    .select([
      "c.id",
      "c.empresa_id",
      "c.numero",
      ESTADO.as("estado"),
      "c.factores",
      "c.cambios",
      "c.publicada_en",
      "c.publicada_por",
      comoTexto("c", "conservar_hasta"),
      "c.registrado_por",
      "c.registrado_en",
    ]);

type Fila = Awaited<ReturnType<ReturnType<typeof consultaDeCriterios>["executeTakeFirstOrThrow"]>>;

const criteriosDe = (fila: Fila, conPersonas: boolean): Criterios => ({
  id: fila.id,
  empresaId: fila.empresa_id,
  numero: fila.numero,
  estado: fila.estado,
  factores: fila.factores,
  cambios: fila.cambios,
  publicadaEn: isoOpcional(fila.publicada_en),
  publicadaPor: conPersonas ? fila.publicada_por : null,
  registradoPor: conPersonas ? fila.registrado_por : null,
  registradoEn: iso(fila.registrado_en),
  conservarHasta: fila.conservar_hasta,
});

const nuevaSal = () => randomBytes(BYTES_DE_LA_SAL).toString("hex");

const gestiona = (deps: DependenciasDeAcceso, usuario: Usuario) =>
  puedeGestionarCriterios(usuario, deps.concesion.empresa);

/** Quien puede publicar una versión: gestiona los criterios y tiene a su empresa en el alcance para escribir. */
const puedePublicar = (deps: DependenciasDeAcceso, usuario: Usuario, criterios: { id: string; empresa_id: string }) =>
  gestiona(deps, usuario) && puede(usuario, "escribir", recursoDe(criterios.empresa_id, criterios.id));

/**
 * El detalle con las constancias que el usuario puede ver: el operador, la suya (contrato 7.2.10.2). Quien puede publicar
 * las ve todas, sin mirar qué operadores nombra su alcance: juntas son la prueba de la publicación simultánea (contrato
 * 7.2.10.1), y así van también en la auditoría de la publicación.
 */
async function conConstancias(
  deps: DependenciasDeAcceso,
  db: Db | Trx,
  usuario: Usuario,
  fila: Fila,
): Promise<CriteriosConConstancias> {
  const suAlcance = puedePublicar(deps, usuario, fila)
    ? sql<boolean>`true`
    : condicionDeAlcance(alcanceDeLectura(filtroDeAlcance(usuario, "leer")), "k");
  const constancias = await db
    .selectFrom("acceso.constancias_de_criterios as k")
    .select(["k.operador_empresa_id", "k.linea", "k.publicada_en"])
    .where("k.criterios_id", "=", fila.id)
    .where(suAlcance)
    .orderBy("k.operador_empresa_id")
    .orderBy("k.linea")
    .execute();
  return {
    ...criteriosDe(fila, gestiona(deps, usuario)),
    constancias: constancias.map((k) => ({
      operadorEmpresaId: k.operador_empresa_id,
      linea: k.linea,
      publicadaEn: iso(k.publicada_en),
    })),
  };
}

type Acceso = {
  /** `null` cuando se piden los borradores del listado sin poder leerlos. */
  criterios: { id: string; numero: number } | null;
  resultado: "permitida" | "rechazada";
};

/**
 * Quién, sobre qué y con qué resultado accedió a un borrador (contrato 7.2.10.2). Es la forma que pide T2-07 hoy: van
 * todos los campos, también los que los criterios no tienen (línea y período). El ADR 0025 (T2-94), en Propuesta, puede
 * cambiarla antes de producción. No lleva factores ni pesos.
 */
const accesoAuditable = (deps: DependenciasDeAcceso, usuario: Usuario, { criterios, resultado }: Acceso) => ({
  actor: usuario.roles.includes("cnrt") ? `cnrt:${usuario.id}` : actorDe(usuario),
  recurso: criterios ? `${RECURSO}/${criterios.id}` : RECURSO,
  parametros: {
    empresa: deps.concesion.empresa,
    linea: null,
    tipoDeDato: "criterios-de-asignacion",
    periodo: null,
    version: criterios?.numero ?? null,
    estabaPublicado: false,
    resultado,
  },
});

const auditarLectura = (deps: DependenciasDeAcceso, db: Db | Trx, usuario: Usuario, acceso: Acceso) =>
  auditarConsulta<TablasDeAcceso>(db, accesoAuditable(deps, usuario, acceso));

/** Un intento de publicar no es una consulta: va con su acción, para no mostrarlo como un acceso de solo lectura. */
function auditarPublicacionRechazada(deps: DependenciasDeAcceso, usuario: Usuario, criterios: Acceso["criterios"]) {
  const { parametros, ...registro } = accesoAuditable(deps, usuario, { criterios, resultado: "rechazada" });
  return auditar<TablasDeAcceso>(deps.db, {
    ...registro,
    accion: "publicar-rechazado",
    antes: null,
    despues: parametros,
  });
}

/** Donde quedan los intentos y las lecturas que la auditoría no pudo anotar: el logger del pedido. */
export type LogDeCriterios = { error(objeto: object, mensaje: string): void };

type SinAuditar = { usuario: Usuario; versiones: readonly { id: string }[]; mensaje: string };

/**
 * Audita lo que no es parte de una escritura. Si no se puede (la auditoría ocupada, T1-640, o cualquier otra falla), el
 * error sale igual y el pedido no se cumple, pero nada diría quién lo intentó ni sobre qué versión: queda en el log
 * (REQ-PLA-003; contrato 7.2.10.2). Van solo los ids, sin nombres ni textos (Ley 25.326, art. 9), y no el error: el motivo
 * lo escribe el manejador común, en el mismo pedido.
 */
async function auditarConRastro(
  log: LogDeCriterios,
  { usuario, versiones, mensaje }: SinAuditar,
  auditarlo: () => Promise<unknown>,
): Promise<void> {
  try {
    await auditarlo();
  } catch (error) {
    log.error({ usuario: usuario.id, versiones: versiones.map(({ id }) => id) }, mensaje);
    throw error;
  }
}

const PUBLICACION_RECHAZADA = "No se pudo auditar un intento rechazado de publicar los criterios";
const LECTURA_RECHAZADA = "No se pudo auditar un intento rechazado de leer borradores de los criterios";
const LECTURA_PERMITIDA = "No se pudo auditar la lectura de borradores de los criterios: no se mostraron";

/** Una versión nueva en borrador. La empresa es la del usuario, nunca la del cuerpo. */
export async function crearCriterios(
  deps: DependenciasDeAcceso,
  usuario: Usuario,
  entrada: DatosDeCriterios,
): Promise<CriteriosConConstancias> {
  const empresa = usuario.empresa;
  // Separación de funciones: el operador también escribe en el módulo, así que el rol se mira acá (contrato 7.2.10.2).
  if (!gestiona(deps, usuario)) throw prohibido("Los criterios de asignación los carga el concesionario");
  exigir(usuario, "escribir", recursoDe(empresa));
  exigirSinErrores(erroresDeCriterios(entrada), "La versión de los criterios", "criterios-invalidos");
  const factores = Object.fromEntries(
    FACTORES.map((factor) => {
      const { peso, medicion } = entrada.factores[factor];
      return [factor, { peso, medicion: medicion.trim() }];
    }),
  ) as DatosDeCriterios["factores"];
  const actor = actorDe(usuario);
  try {
    return await enTransaccion(deps.db, async (trx) => {
      await bloquear(trx, empresa);
      const { numero } = await trx
        .selectFrom("acceso.criterios")
        .select(sql<number>`coalesce(max(numero), 0) + 1`.as("numero"))
        .where("empresa_id", "=", empresa)
        .executeTakeFirstOrThrow();
      const id = nuevoId("cri");
      const sales = { contenido: nuevaSal(), mediciones: nuevaSal() };
      await trx
        .insertInto("acceso.criterios")
        .values({
          id,
          empresa_id: empresa,
          numero,
          factores: JSON.stringify(factores),
          cambios: entrada.cambios?.trim() || null,
          conservar_hasta: conservarHasta(deps.concesion.finDeConcesion),
          registrado_por: actor,
          registrado_en: ahora(deps),
          sal_del_contenido: sales.contenido,
          sal_de_las_mediciones: sales.mediciones,
        })
        .execute();
      const fila = await consultaDeCriterios(trx).where("c.id", "=", id).executeTakeFirstOrThrow();
      const criterios = await conConstancias(deps, trx, usuario, fila);
      // Contrato 7.2.10.2: el contenido de un borrador no va a la auditoría, que sale entera; va su compromiso con sal.
      await auditar<TablasDeAcceso>(trx, {
        actor,
        accion: "crear",
        recurso: `${RECURSO}/${id}`,
        despues: borradorAuditado(criterios, sales),
      });
      await publicar(trx, {
        ...EVENTOS_DE_ACCESO.criteriosCreados,
        datos: { criteriosId: id, empresaId: empresa, numero, conservarHasta: criterios.conservarHasta },
      });
      return criterios;
    });
  } catch (error) {
    if (esDuplicado(error)) throw conflicto("Otra versión de los criterios se registró al mismo tiempo: reintentá");
    throw error;
  }
}

/** Serializa la numeración y la publicación: el número y la hora avanzan juntos. */
const bloquear = (trx: Trx, empresa: string) =>
  sql`select pg_advisory_xact_lock(hashtext(${`acceso.criterios:${empresa}`}))`.execute(trx);

/**
 * Publica un borrador (contrato 7.2.3.3 y 7.2.10.1): pone la fecha y la hora, con las que todos lo ven desde que se
 * confirma la transacción, y deja una constancia con ese mismo instante por cada operador registrado. La que regía queda
 * reemplazada. Un intento sobre un borrador de quien no puede publicarlo queda auditado.
 */
export async function publicarCriterios(
  deps: DependenciasDeAcceso,
  usuario: Usuario,
  id: string,
  log: LogDeCriterios,
): Promise<CriteriosConConstancias> {
  const pedida = await consultaDeCriterios(deps.db).where("c.id", "=", id).executeTakeFirst();
  const autorizado = pedida ? puedePublicar(deps, usuario, pedida) : gestiona(deps, usuario);
  if (!autorizado) {
    if (pedida?.estado === "borrador") {
      await auditarConRastro(log, { usuario, versiones: [pedida], mensaje: PUBLICACION_RECHAZADA }, () =>
        auditarPublicacionRechazada(deps, usuario, pedida),
      );
    }
    // Un concesionario de otra empresa no se entera de que hay un borrador; lo ya publicado lo ven todos.
    if (esConcesionario(usuario) && (!pedida || pedida.estado === "borrador")) throw noEncontrado(TIPO, id);
    throw prohibido("Los criterios de asignación los publica el concesionario");
  }
  if (!pedida) throw noEncontrado(TIPO, id);

  return enTransaccion(deps.db, async (trx) => {
    await bloquear(trx, pedida.empresa_id);
    // Contrato 7.2.10.1: antes de fijar la hora, para que no le falte la constancia a un operador con el alta en curso.
    await bloquearAltasDeOperadores(trx, "exclusivo");
    const antes = await consultaDeCriterios(trx)
      .select(["c.sal_del_contenido", "c.sal_de_las_mediciones"])
      .where("c.id", "=", id)
      .executeTakeFirstOrThrow();
    if (antes.publicada_en !== null) throw conflicto("La versión de los criterios ya está publicada");
    const ultima = await trx
      .selectFrom("acceso.criterios")
      .select(["id", "numero", "publicada_en"])
      .where("empresa_id", "=", antes.empresa_id)
      .where("publicada_en", "is not", null)
      .orderBy("publicada_en", "desc")
      .limit(1)
      .executeTakeFirst();
    const publicadaEn = ahora(deps);
    const motivo = motivoParaNoPublicar(
      { numero: antes.numero, registradoEn: antes.registrado_en },
      ultima?.publicada_en ? { numero: ultima.numero, publicadaEn: ultima.publicada_en } : null,
      publicadaEn,
    );
    if (motivo) throw conflicto(motivo);

    const actor = actorDe(usuario);
    await trx
      .updateTable("acceso.criterios")
      .set({ publicada_en: publicadaEn, publicada_por: actor })
      .where("id", "=", id)
      .execute();
    // El alta sin confirmar de la concesionaria (T1-59) todavía no es un operador registrado.
    const operadores = await trx
      .selectFrom("acceso.operadores")
      .select(["operador_empresa_id", "linea"])
      .where("alta_confirmada_en", "is not", null)
      .execute();
    if (operadores.length > 0) {
      await trx
        .insertInto("acceso.constancias_de_criterios")
        .values(
          operadores.map((operador) => ({
            id: nuevoId("coc"),
            criterios_id: id,
            empresa_id: antes.empresa_id,
            ...operador,
            publicada_en: publicadaEn,
            conservar_hasta: antes.conservar_hasta,
            registrado_por: actor,
          })),
        )
        .execute();
    }
    const fila = await consultaDeCriterios(trx).where("c.id", "=", id).executeTakeFirstOrThrow();
    const criterios = await conConstancias(deps, trx, usuario, fila);
    // Desde acá los pesos son públicos: van con la sal que comprueba el compromiso del alta. Las mediciones, no.
    const sales = { contenido: antes.sal_del_contenido, mediciones: antes.sal_de_las_mediciones };
    await auditar<TablasDeAcceso>(trx, {
      actor,
      accion: "publicar",
      recurso: `${RECURSO}/${id}`,
      antes: borradorAuditado(criteriosDe(antes, true), sales),
      despues: publicacionAuditada(criterios, sales),
    });
    // Contrato 7.2.10.2: el evento avisa, sin factores ni pesos; quien los necesita los pide por la API.
    await publicar(trx, {
      ...EVENTOS_DE_ACCESO.criteriosPublicados,
      datos: {
        criteriosId: id,
        empresaId: antes.empresa_id,
        numero: antes.numero,
        publicadaEn: iso(publicadaEn),
        reemplazaA: ultima?.id ?? null,
      },
    });
    return criterios;
  });
}

/** Una versión: la publicada la lee cualquiera; un borrador, solo quien lo gestiona (404 a los demás), y se audita. */
export async function leerCriterios(
  deps: DependenciasDeAcceso,
  usuario: Usuario,
  id: string,
  log: LogDeCriterios,
): Promise<CriteriosConConstancias> {
  const fila = await consultaDeCriterios(deps.db).where("c.id", "=", id).executeTakeFirst();
  if (!fila) throw noEncontrado(TIPO, id);
  if (fila.estado === "borrador") {
    // `leerVersion` no sirve de modelo: no mira la empresa del usuario.
    const permitida = gestiona(deps, usuario) && puede(usuario, "leer", recursoDe(fila.empresa_id, fila.id));
    const mensaje = permitida ? LECTURA_PERMITIDA : LECTURA_RECHAZADA;
    await auditarConRastro(log, { usuario, versiones: [fila], mensaje }, () =>
      auditarLectura(deps, deps.db, usuario, { criterios: fila, resultado: permitida ? "permitida" : "rechazada" }),
    );
    if (!permitida) throw noEncontrado(TIPO, id);
  }
  return conConstancias(deps, deps.db, usuario, fila);
}

export type FiltroDeCriterios = { estado?: EstadoDeCriterios; despuesDe?: string; limite?: number };

/**
 * Versiones que el usuario puede ver, filtradas en la consulta, de a páginas por id. Cada borrador que se muestra queda
 * auditado antes de responder. Quien pide los borradores sin poder leerlos recibe la lista vacía, y queda auditado; el
 * listado común no es un intento de leer nada reservado.
 */
export async function listarCriterios(
  deps: DependenciasDeAcceso,
  usuario: Usuario,
  filtro: FiltroDeCriterios,
  log: LogDeCriterios,
): Promise<{ criterios: Criterios[]; siguiente: string | null }> {
  const alcance = alcanceDeLectura(filtroDeAlcance(usuario, "leer"));
  const limite = limiteDeListado(filtro.limite);
  const leeBorradores = gestiona(deps, usuario) && puede(usuario, "leer", recursoDe(deps.concesion.empresa));
  if (filtro.estado === "borrador" && !leeBorradores) {
    await auditarConRastro(log, { usuario, versiones: [], mensaje: LECTURA_RECHAZADA }, () =>
      auditarLectura(deps, deps.db, usuario, { criterios: null, resultado: "rechazada" }),
    );
  }
  const borradores = leeBorradores ? condicionDeAlcanceDeVersiones(alcance, "c") : sql<boolean>`false`;
  let consulta = consultaDeCriterios(deps.db)
    .where(sql<boolean>`(c.publicada_en is not null or ${borradores})`)
    .orderBy("c.id")
    .limit(limite + 1);
  if (filtro.estado) consulta = consulta.where(ESTADO, "=", filtro.estado);
  if (filtro.despuesDe) consulta = consulta.where("c.id", ">", filtro.despuesDe);
  const filas = await consulta.execute();
  const pagina = filas.slice(0, limite);
  const reservadas = pagina.filter((fila) => fila.estado === "borrador");
  if (reservadas.length > 0) {
    await auditarConRastro(log, { usuario, versiones: reservadas, mensaje: LECTURA_PERMITIDA }, () =>
      enTransaccion(deps.db, async (trx) => {
        for (const fila of reservadas) {
          await auditarLectura(deps, trx, usuario, { criterios: fila, resultado: "permitida" });
        }
      }),
    );
  }
  return {
    criterios: pagina.map((fila) => criteriosDe(fila, gestiona(deps, usuario))),
    siguiente: filas.length > limite ? (pagina.at(-1)?.id ?? null) : null,
  };
}
