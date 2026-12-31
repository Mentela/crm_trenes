// Casos de uso de los operadores del acceso abierto (REQ-ACC-001; contrato 1.1.1.115, 7.2.1.1 y 7.2.3.4). El alta y
// el cambio de la marca de vinculación son actos del concesionario frente al operador (separación de funciones,
// `dominio/separacion.ts`). Cada escritura va en una transacción que audita y publica el evento.
import { auditar } from "@crm/auditoria";
import { enTransaccion, sql } from "@crm/db";
import { publicar } from "@crm/eventos";
import { exigir, filtroDeAlcance, type Usuario } from "@crm/identidad";
import { conflicto, ErrorDeDominio, noEncontrado, nuevoId } from "@crm/nucleo";
import { type DatosOperadorRegistrado, EVENTOS_DE_ACCESO, type MarcaDeVinculacion } from "../contratos.ts";
import type { TablasDeAcceso } from "../db/esquema.ts";
import type { CausaDeVinculacion } from "../dominio/catalogos.ts";
import { conservarHasta } from "../dominio/conservacion.ts";
import {
  type DatosDeOperador,
  erroresDeOperador,
  erroresDeVinculacion,
  exigirSinErrores,
  type Inscripcion,
  type Vinculacion,
} from "../dominio/operadores.ts";
import { actorDe, exigirSeparacionDeFunciones } from "../dominio/separacion.ts";
import { reevaluarSiYaSeRegistro, registrarLoVencido } from "./aptitud.ts";
import {
  ahora,
  alcanceDeLectura,
  bloquearAltasDeOperadores,
  comoTexto,
  comoTextoOpcional,
  condicionDeAlcance,
  type Db,
  type DependenciasDeAcceso,
  esDuplicado,
  exigirLineaDeLaRed,
  iso,
  isoOpcional,
  limiteDeListado,
  type Trx,
} from "./comun.ts";
import { auditarSinTextos } from "./textosDeLaAuditoria.ts";

export type NuevoOperador = DatosDeOperador & {
  /** Empresa del operador en la identidad (`empresa` del token de sus usuarios). */
  operadorEmpresaId: string;
};

export type Operador = {
  id: string;
  empresaId: string;
  operadorEmpresaId: string;
  linea: string;
  razonSocial: string;
  inscripcion: Inscripcion;
  vinculacion: Vinculacion;
  esLaConcesionaria: boolean;
  /** El alta de la concesionaria como operador vale cuando la confirma otro usuario del concesionario. */
  altaConfirmada: boolean;
  altaConfirmadaPor: string | null;
  altaConfirmadaEn: string | null;
  conservarHasta: string;
  version: number;
  registradoPor: string;
  registradoEn: string;
  actualizadoEn: string;
};

/** Un cambio de la marca, con quién y cuándo lo registró (el historial que pide REQ-ACC-001). */
export type CambioDeVinculacion = Vinculacion & { registradoPor: string; registradoEn: string };

export type OperadorConHistorial = Operador & { historialDeVinculacion: CambioDeVinculacion[] };

const TIPO = "Operador";
const recurso = (id: string) => `acceso.operador/${id}`;

export function consultaDeOperadores(db: Db | Trx) {
  return db
    .selectFrom("acceso.operadores as o")
    .select([
      "o.id",
      "o.empresa_id",
      "o.operador_empresa_id",
      "o.linea",
      "o.razon_social",
      "o.rnof_numero",
      comoTexto("o", "rnof_inscripto_el"),
      "o.rnof_constancia",
      comoTextoOpcional("o", "rnof_vence_el"),
      "o.vinculado",
      "o.causa_vinculacion",
      comoTexto("o", "vinculacion_vigente_desde"),
      "o.vinculacion_fundamento",
      "o.es_la_concesionaria",
      "o.alta_confirmada_por",
      "o.alta_confirmada_en",
      comoTexto("o", "conservar_hasta"),
      "o.version",
      "o.registrado_por",
      "o.registrado_en",
      "o.actualizado_en",
    ]);
}

type Fila = Awaited<ReturnType<ReturnType<typeof consultaDeOperadores>["executeTakeFirstOrThrow"]>>;

export const operadorDe = (fila: Fila): Operador => ({
  id: fila.id,
  empresaId: fila.empresa_id,
  operadorEmpresaId: fila.operador_empresa_id,
  linea: fila.linea,
  razonSocial: fila.razon_social,
  inscripcion: {
    numero: fila.rnof_numero,
    inscriptoEl: fila.rnof_inscripto_el,
    constancia: fila.rnof_constancia,
    venceEl: fila.rnof_vence_el,
  },
  vinculacion: {
    vinculado: fila.vinculado,
    causa: fila.causa_vinculacion as CausaDeVinculacion | null,
    vigenteDesde: fila.vinculacion_vigente_desde,
    fundamento: fila.vinculacion_fundamento,
  },
  esLaConcesionaria: fila.es_la_concesionaria,
  altaConfirmada: fila.alta_confirmada_por !== null,
  altaConfirmadaPor: fila.alta_confirmada_por,
  altaConfirmadaEn: isoOpcional(fila.alta_confirmada_en),
  conservarHasta: fila.conservar_hasta,
  version: fila.version,
  registradoPor: fila.registrado_por,
  registradoEn: iso(fila.registrado_en),
  actualizadoEn: iso(fila.actualizado_en),
});

const alcanceDe = (fila: { id: string; operador_empresa_id: string; linea: string }) => ({
  tipo: TIPO,
  id: fila.id,
  empresa: fila.operador_empresa_id,
  linea: fila.linea,
});

async function historialDe(db: Db | Trx, operadorId: string): Promise<CambioDeVinculacion[]> {
  const filas = await db
    .selectFrom("acceso.vinculaciones as v")
    .select([
      "v.vinculado",
      "v.causa",
      comoTexto("v", "vigente_desde"),
      "v.fundamento",
      "v.registrado_por",
      "v.registrado_en",
    ])
    .where("v.operador_id", "=", operadorId)
    .orderBy("v.registrado_en")
    .orderBy("v.id")
    .execute();
  return filas.map((f) => ({
    vinculado: f.vinculado,
    causa: f.causa as CausaDeVinculacion | null,
    vigenteDesde: f.vigente_desde,
    fundamento: f.fundamento,
    registradoPor: f.registrado_por,
    registradoEn: iso(f.registrado_en),
  }));
}

async function armar(db: Db | Trx, fila: Fila): Promise<OperadorConHistorial> {
  return { ...operadorDe(fila), historialDeVinculacion: await historialDe(db, fila.id) };
}

const publicado = (o: Operador): DatosOperadorRegistrado => ({
  operadorId: o.id,
  empresaId: o.empresaId,
  operadorEmpresaId: o.operadorEmpresaId,
  linea: o.linea,
  inscripcion: { inscriptoEl: o.inscripcion.inscriptoEl, venceEl: o.inscripcion.venceEl },
  vinculacion: marca(o.vinculacion),
  esLaConcesionaria: o.esLaConcesionaria,
  altaConfirmada: o.altaConfirmada,
  conservarHasta: o.conservarHasta,
});

const marca = (v: Vinculacion): MarcaDeVinculacion => ({
  vinculado: v.vinculado,
  causa: v.causa,
  vigenteDesde: v.vigenteDesde,
  fundamento: v.fundamento,
});

const limpiar = (texto: string) => texto.trim();

async function registrarVinculacion(trx: Trx, usuario: Usuario, operador: Operador, conservar: string) {
  await trx
    .insertInto("acceso.vinculaciones")
    .values({
      id: nuevoId("vin"),
      operador_id: operador.id,
      empresa_id: usuario.empresa,
      operador_empresa_id: operador.operadorEmpresaId,
      linea: operador.linea,
      vinculado: operador.vinculacion.vinculado,
      causa: operador.vinculacion.causa,
      vigente_desde: operador.vinculacion.vigenteDesde,
      fundamento: operador.vinculacion.fundamento,
      conservar_hasta: conservar,
      registrado_por: actorDe(usuario),
    })
    .execute();
}

/**
 * Alta de un operador inscripto en el RNOF con su marca de vinculación (REQ-ACC-001). La hace un usuario concesionario
 * de otra empresa que la del operador. Si el operador es la propia concesionaria, el alta queda pendiente hasta que
 * la confirme otro usuario concesionario (`confirmarAltaDeOperador`) y la marca queda fija en «vinculado».
 */
export async function registrarOperador(
  deps: DependenciasDeAcceso,
  usuario: Usuario,
  entrada: NuevoOperador,
): Promise<OperadorConHistorial> {
  const datos: DatosDeOperador = {
    razonSocial: limpiar(entrada.razonSocial),
    linea: entrada.linea,
    inscripcion: {
      numero: limpiar(entrada.inscripcion.numero),
      inscriptoEl: entrada.inscripcion.inscriptoEl,
      constancia: limpiar(entrada.inscripcion.constancia),
      venceEl: entrada.inscripcion.venceEl ?? null,
    },
    vinculacion: {
      ...entrada.vinculacion,
      causa: entrada.vinculacion.causa ?? null,
      fundamento: limpiar(entrada.vinculacion.fundamento),
    },
  };
  const operadorEmpresaId = entrada.operadorEmpresaId;
  exigir(usuario, "escribir", { tipo: TIPO, empresa: operadorEmpresaId, linea: datos.linea });
  const { esLaConcesionaria } = exigirSeparacionDeFunciones({
    usuario,
    operadorEmpresaId,
    empresaConcesionaria: deps.concesion.empresa,
    cargadoPor: null,
  });
  exigirSinErrores(erroresDeOperador(datos, { esLaConcesionaria }), "El operador");
  await exigirLineaDeLaRed(deps.db, datos.linea);

  const id = nuevoId("ope");
  const conservar = conservarHasta(deps.concesion.finDeConcesion);
  const actor = actorDe(usuario);
  try {
    return await enTransaccion(deps.db, async (trx) => {
      await bloquearAltasDeOperadores(trx, "compartido");
      // Se lee con el bloqueo tomado: el `now()` de la base es el inicio de la transacción, y un alta que esperó a una
      // publicación figuraría registrada antes que ella, sin su constancia (contrato 7.2.10.1).
      const registradoEn = ahora(deps);
      await trx
        .insertInto("acceso.operadores")
        .values({
          id,
          empresa_id: usuario.empresa,
          operador_empresa_id: operadorEmpresaId,
          linea: datos.linea,
          razon_social: datos.razonSocial,
          rnof_numero: datos.inscripcion.numero,
          rnof_inscripto_el: datos.inscripcion.inscriptoEl,
          rnof_constancia: datos.inscripcion.constancia,
          rnof_vence_el: datos.inscripcion.venceEl,
          vinculado: datos.vinculacion.vinculado,
          causa_vinculacion: datos.vinculacion.causa,
          vinculacion_vigente_desde: datos.vinculacion.vigenteDesde,
          vinculacion_fundamento: datos.vinculacion.fundamento,
          es_la_concesionaria: esLaConcesionaria,
          // El alta de un tercero vale en el acto; la de la concesionaria espera a un segundo usuario.
          alta_confirmada_por: esLaConcesionaria ? null : actor,
          alta_confirmada_en: esLaConcesionaria ? null : registradoEn,
          conservar_hasta: conservar,
          registrado_por: actor,
          registrado_en: registradoEn,
        })
        .execute();
      const fila = await consultaDeOperadores(trx).where("o.id", "=", id).executeTakeFirstOrThrow();
      await registrarVinculacion(trx, usuario, operadorDe(fila), conservar);
      const operador = await armar(trx, fila);
      await auditarSinTextos(trx, { de: "operador", actor, accion: "crear", recurso: recurso(id), despues: operador });
      await publicar(trx, { ...EVENTOS_DE_ACCESO.operadorRegistrado, datos: publicado(operador) });
      return operador;
    });
  } catch (error) {
    if (esDuplicado(error))
      throw conflicto(`La empresa ${operadorEmpresaId} ya es operador en la línea ${datos.linea}`);
    throw error;
  }
}

/**
 * Confirmación del alta de la concesionaria como operador: la da un usuario concesionario distinto de quien la cargó
 * (separación de funciones). El alta de un tercero ya vale desde que se registra: confirmarla es un 409.
 */
export async function confirmarAltaDeOperador(
  deps: DependenciasDeAcceso,
  usuario: Usuario,
  id: string,
): Promise<OperadorConHistorial> {
  return enTransaccion(deps.db, async (trx) => {
    // Antes que la fila: el orden de los bloqueos está en `bloquearAltasDeOperadores`.
    await bloquearAltasDeOperadores(trx, "compartido");
    const fila = await consultaDeOperadores(trx).where("o.id", "=", id).forUpdate().executeTakeFirst();
    if (!fila) throw noEncontrado(TIPO, id);
    exigir(usuario, "escribir", alcanceDe(fila));
    exigirSeparacionDeFunciones({
      usuario,
      operadorEmpresaId: fila.operador_empresa_id,
      empresaConcesionaria: deps.concesion.empresa,
      cargadoPor: fila.registrado_por,
    });
    if (fila.alta_confirmada_por !== null) throw conflicto("El alta del operador ya está confirmada");
    await registrarLoVencido(deps, trx, id);
    const anterior = await armar(trx, fila);
    const actor = actorDe(usuario);
    await trx
      .updateTable("acceso.operadores")
      .set({
        alta_confirmada_por: actor,
        alta_confirmada_en: ahora(deps),
        version: sql<number>`version + 1`,
        actualizado_en: sql<Date>`now()`,
      })
      .where("id", "=", id)
      .execute();
    const operador = await armar(trx, await consultaDeOperadores(trx).where("o.id", "=", id).executeTakeFirstOrThrow());
    await auditarSinTextos(trx, {
      de: "operador",
      actor,
      accion: "confirmar-alta",
      recurso: recurso(id),
      antes: anterior,
      despues: operador,
    });
    await publicar(trx, {
      ...EVENTOS_DE_ACCESO.altaDeOperadorConfirmada,
      datos: {
        operadorId: id,
        empresaId: operador.empresaId,
        operadorEmpresaId: operador.operadorEmpresaId,
        linea: operador.linea,
        confirmadaEn: operador.altaConfirmadaEn as string,
      },
    });
    await reevaluarSiYaSeRegistro(deps, trx, id, actor);
    return operador;
  });
}

export type CambioDeMarca = Omit<Vinculacion, "causa"> & { causa?: CausaDeVinculacion | null };

/**
 * Cambio de la marca de vinculación (REQ-ACC-001; contrato 7.2.3.4). Queda en el historial y en la auditoría con su
 * vigencia y su fundamento. La marca de la concesionaria inscripta como operador es fija: «vinculado» por ser el
 * concesionario.
 */
export async function cambiarVinculacion(
  deps: DependenciasDeAcceso,
  usuario: Usuario,
  id: string,
  cambio: CambioDeMarca,
): Promise<OperadorConHistorial> {
  return enTransaccion(deps.db, async (trx) => {
    const fila = await consultaDeOperadores(trx).where("o.id", "=", id).forUpdate().executeTakeFirst();
    if (!fila) throw noEncontrado(TIPO, id);
    exigir(usuario, "escribir", alcanceDe(fila));
    const { esLaConcesionaria } = exigirSeparacionDeFunciones({
      usuario,
      operadorEmpresaId: fila.operador_empresa_id,
      empresaConcesionaria: deps.concesion.empresa,
      cargadoPor: null,
    });
    if (esLaConcesionaria) {
      throw new ErrorDeDominio({
        codigo: "marca-fija",
        titulo: "La marca de la concesionaria no cambia",
        estado: 422,
        detalle: "La concesionaria inscripta como operador es «vinculado» por ser el concesionario (contrato 7.2.3.4)",
        errores: [{ campo: "vinculado", mensaje: "Marca fija en «vinculado»" }],
      });
    }
    const vinculacion: Vinculacion = {
      vinculado: cambio.vinculado,
      causa: cambio.causa ?? null,
      vigenteDesde: cambio.vigenteDesde,
      fundamento: limpiar(cambio.fundamento),
    };
    const errores = erroresDeVinculacion(vinculacion, { esLaConcesionaria });
    if (errores.length === 0 && vinculacion.vigenteDesde < fila.vinculacion_vigente_desde) {
      errores.push({
        campo: "vinculacion.vigenteDesde",
        mensaje: `La marca nueva no rige antes que la vigente (desde el ${fila.vinculacion_vigente_desde})`,
      });
    }
    exigirSinErrores(errores, "La marca de vinculación");

    const anterior = await armar(trx, fila);
    await trx
      .updateTable("acceso.operadores")
      .set({
        vinculado: vinculacion.vinculado,
        causa_vinculacion: vinculacion.causa,
        vinculacion_vigente_desde: vinculacion.vigenteDesde,
        vinculacion_fundamento: vinculacion.fundamento,
        version: sql<number>`version + 1`,
        actualizado_en: sql<Date>`now()`,
      })
      .where("id", "=", id)
      .execute();
    const nueva = await consultaDeOperadores(trx).where("o.id", "=", id).executeTakeFirstOrThrow();
    await registrarVinculacion(trx, usuario, operadorDe(nueva), fila.conservar_hasta);
    const operador = await armar(trx, nueva);
    await auditar<TablasDeAcceso>(trx, {
      // Sin textos reservados: el fundamento queda en claro (`dominio/textosEnLaAuditoria.ts`).
      actor: actorDe(usuario),
      accion: "cambiar-vinculacion",
      recurso: recurso(id),
      antes: { vinculacion: anterior.vinculacion, version: anterior.version },
      despues: { vinculacion: operador.vinculacion, version: operador.version },
    });
    await publicar(trx, {
      ...EVENTOS_DE_ACCESO.vinculacionCambiada,
      datos: {
        operadorId: id,
        empresaId: operador.empresaId,
        operadorEmpresaId: operador.operadorEmpresaId,
        linea: operador.linea,
        anterior: {
          vinculado: anterior.vinculacion.vinculado,
          causa: anterior.vinculacion.causa,
          vigenteDesde: anterior.vinculacion.vigenteDesde,
        },
        vinculacion: marca(operador.vinculacion),
        version: operador.version,
      },
    });
    return operador;
  });
}

/** Un operador por id con el historial de su marca, si el usuario lo puede ver; si no, 404. */
export async function leerOperador(
  deps: DependenciasDeAcceso,
  usuario: Usuario,
  id: string,
): Promise<OperadorConHistorial> {
  const fila = await consultaDeOperadores(deps.db).where("o.id", "=", id).executeTakeFirst();
  if (!fila) throw noEncontrado(TIPO, id);
  exigir(usuario, "leer", alcanceDe(fila));
  return armar(deps.db, fila);
}

export type FiltroDeOperadores = { linea?: string; vinculado?: boolean; despuesDe?: string; limite?: number };

/** Operadores que el usuario puede ver, filtrados por su alcance en la consulta, por id y de a páginas. */
export async function listarOperadores(
  deps: DependenciasDeAcceso,
  usuario: Usuario,
  filtro: FiltroDeOperadores = {},
): Promise<{ operadores: Operador[]; siguiente: string | null }> {
  const alcance = alcanceDeLectura(filtroDeAlcance(usuario, "leer"));
  const limite = limiteDeListado(filtro.limite);
  let consulta = consultaDeOperadores(deps.db)
    .where(condicionDeAlcance(alcance, "o"))
    .orderBy("o.id")
    .limit(limite + 1);
  if (filtro.linea) consulta = consulta.where("o.linea", "=", filtro.linea);
  if (filtro.vinculado !== undefined) consulta = consulta.where("o.vinculado", "=", filtro.vinculado);
  if (filtro.despuesDe) consulta = consulta.where("o.id", ">", filtro.despuesDe);
  const filas = await consulta.execute();
  const pagina = filas.slice(0, limite);
  return {
    operadores: pagina.map(operadorDe),
    siguiente: filas.length > limite ? (pagina.at(-1)?.id ?? null) : null,
  };
}
