// Casos de uso del peaje máximo (REQ-PEA-001; PBCG 2.1.1.108 a 2.1.1.110 y 3.2.6; contrato 13.1.2, 13.2.8, 13.2.9 y
// 13.3; anexo IV 3). Toda escritura va en una transacción que también audita y publica el evento (outbox).
// Autorización por recurso (contrato 7.2.10.2): registrar un valor exige el rol `concesionario` (separación de
// funciones: un operador o un subcontratista no fija el tope de su propio peaje) y `exigir` sobre la línea de la
// concesionaria; leer filtra el alcance en SQL.
import { auditar } from "@crm/auditoria";
import { condicionDeAlcance, enTransaccion, type Kysely, sql, type Transaction } from "@crm/db";
import { publicar } from "@crm/eventos";
import { exigir, filtroDeAlcance, type Usuario } from "@crm/identidad";
import { conflicto, ErrorDeDominio, noEncontrado, nuevoId, prohibido } from "@crm/nucleo";
import { type DatosPeajeMaximoRegistrado, EVENTOS_DE_PEAJE } from "../contratos.ts";
import type { TablasDePeaje } from "../db/esquema.ts";
import {
  aCienmilesimos,
  aTexto,
  type Causa,
  type DatosDeValor,
  erroresDeSecuencia,
  erroresDeValor,
  exigirSinErrores,
  fechaValida,
  upDe,
  type ValorRegistrado,
  vigenteEn,
} from "../dominio/peajeMaximo.ts";

type Db = Kysely<TablasDePeaje>;
type Trx = Transaction<TablasDePeaje>;

export type DependenciasDePeaje = {
  /** El Kysely de la base única. */
  db: Db;
};

/** Un valor del peaje máximo como lo ven las rutas. */
export type ValorDePeajeMaximo = ValorRegistrado & {
  empresaId: string;
  registradoPor: string;
  registradoEn: string;
};

const TIPO = "Peaje máximo";
const recurso = (id: string) => `peaje.peaje-maximo/${id}`;
const actorDe = (usuario: Usuario) => `usuario:${usuario.id}`;

/** Solo el concesionario fija el peaje máximo (separación de funciones; contrato 13.1.2 y 7.2.10.2). */
const ROL_QUE_REGISTRA = "concesionario";

function consultaDeValores(db: Db | Trx) {
  return db
    .selectFrom("peaje.valores_peaje_maximo as v")
    .select([
      "v.id",
      "v.empresa_id",
      "v.linea",
      "v.causa",
      sql<string>`v.valor::text`.as("valor"),
      sql<string | null>`v.componente_recomposicion::text`.as("componente_recomposicion"),
      "v.acto",
      sql<string>`v.acto_fecha::text`.as("acto_fecha"),
      "v.ramal",
      sql<string | null>`v.km_desde::text`.as("km_desde"),
      sql<string | null>`v.km_hasta::text`.as("km_hasta"),
      sql<string>`v.vigente_desde::text`.as("vigente_desde"),
      sql<string | null>`v.vigente_hasta::text`.as("vigente_hasta"),
      "v.registrado_por",
      "v.registrado_en",
    ]);
}

type Fila = Awaited<ReturnType<ReturnType<typeof consultaDeValores>["executeTakeFirstOrThrow"]>>;

const valorDe = (fila: Fila): ValorDePeajeMaximo => ({
  id: fila.id,
  empresaId: fila.empresa_id,
  linea: fila.linea,
  causa: fila.causa as Causa,
  valor: fila.valor,
  componenteRecomposicion: fila.componente_recomposicion,
  acto: { descripcion: fila.acto, fecha: fila.acto_fecha },
  vigenteDesde: fila.vigente_desde,
  vigenteHasta: fila.vigente_hasta,
  tramo:
    fila.ramal === null ? null : { ramal: fila.ramal, kmDesde: Number(fila.km_desde), kmHasta: Number(fila.km_hasta) },
  registradoPor: fila.registrado_por,
  registradoEn: new Date(fila.registrado_en).toISOString(),
});

const publicado = (valor: ValorDePeajeMaximo): DatosPeajeMaximoRegistrado => ({
  valorId: valor.id,
  empresaId: valor.empresaId,
  linea: valor.linea,
  causa: valor.causa,
  valor: valor.valor,
  componenteRecomposicion: valor.componenteRecomposicion,
  acto: valor.acto,
  vigenteDesde: valor.vigenteDesde,
  vigenteHasta: valor.vigenteHasta,
  tramo: valor.tramo,
  up: valor.tramo === null ? upDe(valor.valor) : null,
});

/** Condición del alcance de lectura del usuario, en SQL (empresa, línea y ramal; contrato 7.2.10.2). */
const alcanceDeLectura = (usuario: Usuario) =>
  condicionDeAlcance(filtroDeAlcance(usuario, "leer"), { empresa: "empresa_id", linea: "linea", ramal: "ramal" });

/** Montos normalizados a 5 decimales, para guardar y publicar siempre la misma forma. */
const normalizarMonto = (texto: string) => aTexto(aCienmilesimos(texto) as number);

async function comprobarRamal(trx: Trx, linea: string, ramal: string) {
  const { rows } = await sql<{ linea: string }>`select linea from red.ramales where id = ${ramal}`.execute(trx);
  if (rows[0]?.linea !== linea) {
    exigirSinErrores([{ campo: "tramo.ramal", mensaje: `El ramal ${ramal} no está en la línea ${linea} de la red` }]);
  }
}

/** Errores de la base que son un conflicto con otro valor: unicidad (23505) o superposición de tramos (23P01). */
function comoConflicto(error: unknown): never {
  const codigo = (error as { code?: string }).code;
  if (codigo === "23505") throw conflicto("Ya hay un valor de esa línea que empieza ese día, o su adjudicación");
  if (codigo === "23P01") throw conflicto("Ya hay un incremento de ese tramo que se superpone en km y en fechas");
  throw error;
}

/**
 * Registra un valor del peaje máximo de una línea (REQ-PEA-001): el inicial con el acto de adjudicación, dentro del
 * piso y el tope del art. 7 del PBCP; cada uno de los siguientes, como registro nuevo con su causa, su acto y su
 * vigencia. Nunca edita ni borra uno anterior.
 */
export async function registrarValorDePeajeMaximo(
  deps: DependenciasDePeaje,
  usuario: Usuario,
  entrada: DatosDeValor,
): Promise<ValorDePeajeMaximo> {
  // Separación de funciones: antes que nada, y sin mirar el recurso, solo el concesionario registra.
  if (!usuario.roles.includes(ROL_QUE_REGISTRA)) {
    throw prohibido("Solo el concesionario registra el peaje máximo (separación de funciones)");
  }
  const datos: DatosDeValor = {
    ...entrada,
    acto: { descripcion: entrada.acto.descripcion.trim(), fecha: entrada.acto.fecha },
    componenteRecomposicion: entrada.componenteRecomposicion ?? null,
    vigenteHasta: entrada.vigenteHasta ?? null,
    tramo: entrada.tramo ?? null,
  };
  exigirSinErrores(erroresDeValor(datos));
  const valor = normalizarMonto(datos.valor);
  const componente = datos.componenteRecomposicion ? normalizarMonto(datos.componenteRecomposicion) : null;

  return enTransaccion(deps.db, async (trx) => {
    // Un valor por vez en cada línea: la secuencia del historial se comprueba sin carreras.
    await sql`select pg_advisory_xact_lock(hashtext(${`peaje.peaje-maximo:${datos.linea}`}))`.execute(trx);
    const historial = (
      await consultaDeValores(trx).where("v.linea", "=", datos.linea).orderBy("v.vigente_desde").execute()
    ).map(valorDe);
    // El peaje máximo es de la concesionaria de la línea: la de su adjudicación, o la del usuario para la primera.
    const empresa = historial.find((v) => v.causa === "adjudicacion")?.empresaId ?? usuario.empresa;
    exigir(usuario, "escribir", {
      tipo: TIPO,
      empresa,
      linea: datos.linea,
      ...(datos.tramo ? { ramal: datos.tramo.ramal } : {}),
    });
    exigirSinErrores(erroresDeSecuencia(datos, historial));
    if (datos.tramo) await comprobarRamal(trx, datos.linea, datos.tramo.ramal);

    const id = nuevoId("pmx");
    await trx
      .insertInto("peaje.valores_peaje_maximo")
      .values({
        id,
        empresa_id: empresa,
        linea: datos.linea,
        causa: datos.causa,
        valor,
        componente_recomposicion: componente,
        acto: datos.acto.descripcion,
        acto_fecha: datos.acto.fecha,
        ramal: datos.tramo?.ramal ?? null,
        km_desde: datos.tramo?.kmDesde ?? null,
        km_hasta: datos.tramo?.kmHasta ?? null,
        vigente_desde: datos.vigenteDesde,
        vigente_hasta: datos.vigenteHasta ?? null,
        registrado_por: actorDe(usuario),
      })
      .execute()
      .catch(comoConflicto);
    const registrado = valorDe(await consultaDeValores(trx).where("v.id", "=", id).executeTakeFirstOrThrow());
    await auditar<TablasDePeaje>(trx, {
      actor: actorDe(usuario),
      accion: "crear",
      recurso: recurso(id),
      despues: registrado,
    });
    await publicar(trx, { ...EVENTOS_DE_PEAJE.peajeMaximoRegistrado, datos: publicado(registrado) });
    return registrado;
  });
}

/** Un valor por id, si el usuario lo puede ver; si no existe o es de otro alcance, 404. */
export async function leerValorDePeajeMaximo(
  deps: DependenciasDePeaje,
  usuario: Usuario,
  id: string,
): Promise<ValorDePeajeMaximo> {
  const fila = await consultaDeValores(deps.db)
    .where("v.id", "=", id)
    .where(alcanceDeLectura(usuario).enAlias("v"))
    .executeTakeFirst();
  if (!fila) throw noEncontrado(TIPO, id);
  return valorDe(fila);
}

export type FiltroDeValores = { linea?: string; despuesDe?: string; limite?: number };

/** Límite de un listado: 50 por omisión, hasta 200. */
const limiteDeListado = (limite: number | undefined) => Math.min(Math.max(Math.trunc(limite ?? 50), 1), 200);

/**
 * Historial del peaje máximo que el usuario puede ver, filtrado por su alcance en la consulta, en orden de línea y
 * vigencia, de a páginas con un cursor (`despuesDe`: el id del último de la página anterior).
 */
export async function listarValoresDePeajeMaximo(
  deps: DependenciasDePeaje,
  usuario: Usuario,
  filtro: FiltroDeValores = {},
): Promise<{ valores: ValorDePeajeMaximo[]; siguiente: string | null }> {
  const limite = limiteDeListado(filtro.limite);
  let consulta = consultaDeValores(deps.db)
    .where(alcanceDeLectura(usuario).enAlias("v"))
    .orderBy("v.linea")
    .orderBy("v.vigente_desde")
    .orderBy("v.id")
    .limit(limite + 1);
  if (filtro.linea) consulta = consulta.where("v.linea", "=", filtro.linea);
  if (filtro.despuesDe) {
    // El cursor también pasa por el alcance: un id ajeno no sirve para saber si existe (da una página vacía).
    consulta = consulta.where(
      sql<boolean>`(v.linea, v.vigente_desde, v.id) > (
        select c.linea, c.vigente_desde, c.id from peaje.valores_peaje_maximo c
         where c.id = ${filtro.despuesDe} and ${alcanceDeLectura(usuario).enAlias("c")})`,
    );
  }
  const filas = await consulta.execute();
  const pagina = filas.slice(0, limite).map(valorDe);
  return { valores: pagina, siguiente: filas.length > limite ? (pagina.at(-1)?.id ?? null) : null };
}

export type ConsultaDeVigente = { linea: string; fecha: string; ramal?: string; km?: number };

function exigirConsulta(consulta: ConsultaDeVigente) {
  const errores = [];
  if (!fechaValida(consulta.fecha)) errores.push({ campo: "fecha", mensaje: "Fecha como AAAA-MM-DD" });
  if ((consulta.ramal === undefined) !== (consulta.km === undefined)) {
    errores.push({
      campo: consulta.ramal === undefined ? "ramal" : "km",
      mensaje: "Un punto de un tramo se consulta con ramal y km",
    });
  }
  if (errores.length > 0) {
    throw new ErrorDeDominio({
      codigo: "consulta-invalida",
      titulo: "La consulta no es válida",
      estado: 422,
      errores,
    });
  }
}

/** Historial de una línea que el usuario puede ver, para elegir el vigente con las reglas de `dominio/`. */
async function historialVisible(deps: DependenciasDePeaje, usuario: Usuario, linea: string) {
  const filas = await consultaDeValores(deps.db)
    .where("v.linea", "=", linea)
    .where(alcanceDeLectura(usuario).enAlias("v"))
    .execute();
  return filas.map(valorDe);
}

const sinVigente = (linea: string, fecha: string) =>
  noEncontrado(TIPO, `No hay peaje máximo vigente de ${linea} al ${fecha}`);

/**
 * El único peaje máximo vigente para una línea, una fecha y, si se da, un punto de un tramo (ramal y km): el del
 * incremento de ese tramo si rige, o el de la línea.
 */
export async function peajeMaximoVigente(
  deps: DependenciasDePeaje,
  usuario: Usuario,
  consulta: ConsultaDeVigente,
): Promise<{ linea: string; fecha: string; valor: ValorDePeajeMaximo }> {
  exigirConsulta(consulta);
  const historial = await historialVisible(deps, usuario, consulta.linea);
  const tramo =
    consulta.ramal !== undefined && consulta.km !== undefined ? { ramal: consulta.ramal, km: consulta.km } : undefined;
  const valor = vigenteEn(historial, { fecha: consulta.fecha, tramo }) as ValorDePeajeMaximo | null;
  if (!valor) throw sinVigente(consulta.linea, consulta.fecha);
  return { linea: consulta.linea, fecha: consulta.fecha, valor };
}

/** Anexo IV 3: la UP a una fecha, 100 veces el peaje máximo de la línea vigente ese día (los tramos no la mueven). */
export async function unidadDePenalizacion(
  deps: DependenciasDePeaje,
  usuario: Usuario,
  consulta: { linea: string; fecha: string },
): Promise<{ linea: string; fecha: string; peajeMaximo: string; up: string; valorId: string; norma: string }> {
  exigirConsulta(consulta);
  const historial = await historialVisible(deps, usuario, consulta.linea);
  const valor = vigenteEn(historial, { fecha: consulta.fecha });
  if (!valor) throw sinVigente(consulta.linea, consulta.fecha);
  return {
    linea: consulta.linea,
    fecha: consulta.fecha,
    peajeMaximo: valor.valor,
    up: upDe(valor.valor),
    valorId: valor.id,
    norma: "Anexo IV 3: UP = 100 × peaje máximo vigente",
  };
}
