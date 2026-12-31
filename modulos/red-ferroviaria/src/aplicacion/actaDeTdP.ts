// El Acta de Toma de Posesión de una línea por HTTP (T1-421; REQ-RED-022; PBCG 2.1.1.1; contrato 5.4.1, 5.4.2, 6.1.4 a
// 6.1.6 y 9.6.7; plan/decisiones.md, 2026-12-24): la registra un usuario del concesionario con alcance sobre la línea
// entera y la confirma otro con el mismo alcance. Pendiente, no congela nada ni cierra la carga inicial. Confirmarla
// llama a `registrarActaDeTdP`, que congela la red, y no tiene vuelta atrás.
//
// Se congela exactamente lo que se registró. Al registrar se guardan dos huellas de la red que rige el día del acta: la
// del inventario que se va a congelar y la de lo demás que cierra la carga inicial (`huellaDelResto`). Al confirmar se
// vuelven a tomar con el candado que comparten la carga inicial y las correcciones; si alguna es otra, 409.
import type { Almacen } from "@crm/archivos";
import { auditar } from "@crm/auditoria";
import { condicionDeAlcance, type Kysely, sql, type Transaction } from "@crm/db";
import { publicar } from "@crm/eventos";
import type { Usuario } from "@crm/identidad";
import { ErrorDeDominio, noEncontrado, nuevoId, relojDelSistema } from "@crm/nucleo";
import {
  type CantidadesDelInventario,
  type Conexion,
  type ContenidoDelInventarioDeInicio,
  type DatosActaDeTdP,
  EVENTOS_DE_RED_FERROVIARIA,
  type LeerActaDeBienes,
} from "../contratos.ts";
import {
  actaDeUnFormatoAnterior,
  actaIncompleta,
  actaPendiente,
  actaYaRespondida,
  almacenSinRespuesta,
  contraBienes,
  type DatosDelActa,
  type EntradaDelActa,
  type EstadoDelActa,
  esLaMismaPersona,
  exigirLaDeBienes,
  exigirOtraPersona,
  motivoDelDescarte,
  pdfAlterado,
  redCambiada,
  sinControlDeBienes,
  validarActa,
} from "../dominio/actaDeTdP.ts";
import type { FueraDeTramo } from "../dominio/fueraDeTramo.ts";
import { huellaDeContenido, nuevaSal } from "../dominio/huella.ts";
import { inventarioDeInicioRegistrado, inventarioDeInicioVacio } from "../dominio/inventarioDeInicio.ts";
import {
  type EstacionMasAllaDelLimite,
  FORMATO_DEL_INVENTARIO,
  type Omision,
  type OmisionPedida,
  type TextoCorregido,
  textosCorregidos,
  validarOmisiones,
} from "../dominio/redRecibida.ts";
import { type FechaCivil, fechaCivilEnArgentina } from "../dominio/vigencia.ts";
import { kmSinDatoDeLasCapas } from "./capasDelInventario.ts";
import { CONDICIONES_REGISTRADAS } from "./condicionLegal.ts";
import { almacenDeLasActas, type PdfNuevo, subirPdf, validarPdf } from "./conformidades.ts";
import { noDadoDeBaja } from "./dadosDeBaja.ts";
import { sinCitarLaFila } from "./errorSinLaFila.ts";
import {
  contextoDe,
  type DependenciasDeEscritura,
  esDelConcesionario,
  exigirConcesionarioDeLaRed,
  exigirEscrituraDeLaRed,
  exigirTextosAdmitidos,
  type TablasDeEscritura,
} from "./escrituraDelUsuario.ts";
import { fueraDeTramoALaFecha } from "./fueraDeTramo.ts";
import {
  candadoDelActaDeTdP,
  contar,
  contenidoDelActa,
  elementosDeLaRedALaFecha,
  exigirLinea,
  leerInventario,
  redRecibidaALaFecha,
  registrarActaDeTdP,
} from "./inventarioDeInicio.ts";
import {
  aCursor,
  alcanceDeLaRed,
  idDelCursor,
  importacionesDelUsuario,
  limiteDeListado,
  type ResumenDeImportacion,
  sinDatoParaRelevar,
} from "./lecturas.ts";

type Trx = Transaction<TablasDeEscritura>;

export type DependenciasDelActa = DependenciasDeEscritura & {
  /** Almacén con bloqueo de objetos para el PDF del acta. Sin él, registrar y confirmar responden 503. */
  almacen?: Almacen;
  tamanoMaximoDeArchivo?: number;
  /** El acta con que se congeló el inventario inicial de bienes. Sin él, confirmar responde 503 y no congela nada. */
  actaDeBienes?: LeerActaDeBienes;
};

export const recursoDelActa = (id: string) => `red-ferroviaria.acta-de-tdp/${id}`;

const ahoraDe = (deps: DependenciasDelActa) => (deps.reloj ?? relojDelSistema).ahora();

/** El Acta de TdP como sale por HTTP: sin los usuarios, que quedan en la base y en la auditoría. */
export type ActaDeTdP = DatosDelActa & {
  actaId: string;
  estado: EstadoDelActa;
  /** SHA-256 y tamaño del PDF firmado. */
  pdf: { huella: string; tamano: number };
  /** La huella del inventario que se congela al confirmarla. */
  huellaDelInventario: string;
  registradaEn: string;
  /** Si la registró quien pregunta: entonces la confirma otro. */
  registradaPorVos: boolean;
  respondidaEn: string | null;
  motivoDelDescarte: string | null;
  inventarioId: string | null;
};

type FilaDelActa = {
  id: string;
  linea: string;
  fecha: FechaCivil;
  referencia: string;
  clave: string;
  version: string;
  huella: string;
  tamano: string;
  huella_del_inventario: string;
  huella_del_resto: string;
  registrada_por: string;
  registrada_en: Date;
  estado: EstadoDelActa;
  respondida_en: Date | null;
  motivo_del_descarte: string | null;
  inventario_id: string | null;
  formato: number;
  textos_omitidos: Omision[];
  /** El valor al azar de sus dos huellas; `null` en una del formato 1. No sale de acá (Ley 25.326). */
  sal: string | null;
};

const COLUMNAS = sql`
  a.id::text as id, a.linea, a.fecha_del_acta::text as fecha, a.referencia_del_acta as referencia,
  a.archivo_clave as clave, a.archivo_version as version, a.archivo_huella as huella, a.archivo_tamano::text as tamano,
  a.huella_del_inventario, a.huella_del_resto, a.registrada_por, a.registrada_en, a.estado, a.respondida_en,
  a.motivo_del_descarte, a.inventario_id::text as inventario_id, a.formato, a.textos_omitidos, a.sal`;

const datosDe = (f: FilaDelActa): DatosDelActa => ({
  linea: f.linea,
  fechaDelActa: f.fecha,
  referenciaDelActa: f.referencia,
});

const aActa = (f: FilaDelActa, usuario: Usuario): ActaDeTdP => ({
  actaId: f.id,
  ...datosDe(f),
  estado: f.estado,
  pdf: { huella: f.huella, tamano: Number(f.tamano) },
  huellaDelInventario: f.huella_del_inventario,
  registradaEn: f.registrada_en.toISOString(),
  registradaPorVos: esLaMismaPersona(f.registrada_por, contextoDe(usuario).actor),
  respondidaEn: f.respondida_en?.toISOString() ?? null,
  motivoDelDescarte: f.motivo_del_descarte,
  inventarioId: f.inventario_id,
});

const datosDelEvento = (f: FilaDelActa): DatosActaDeTdP => ({
  actaId: f.id,
  ...datosDe(f),
  huellaDelPdf: f.huella,
});

async function leerActa(conexion: Conexion, id: string): Promise<FilaDelActa> {
  const { rows } = await sql<FilaDelActa>`
    select ${COLUMNAS} from red_ferroviaria.actas_de_tdp a where a.id = ${id}::bigint`.execute(conexion);
  if (!rows[0]) throw noEncontrado("Acta de Toma de Posesión", id);
  return rows[0];
}

/** El acta sigue pendiente; se llama con el candado de la línea tomado. */
async function leerPendiente(trx: Trx, id: string): Promise<FilaDelActa> {
  const acta = await leerActa(trx, id);
  if (acta.estado !== "pendiente") throw actaYaRespondida(acta.estado);
  return acta;
}

// ---------------------------------------------------------------------------------------------------------------------
// Qué cuenta como cambio de la red

/**
 * De cada archivo importado en la línea, el informe de su última importación. Importarlo otra vez guarda otra fila aunque
 * no cargue nada (REQ-RED-004): por archivo, repetirlo no cambia la red ni cuenta dos veces la misma fila observada.
 */
const informesPorArchivo = (linea: string) => sql`(
  select distinct on (listado, huella) listado, huella, informe
    from red_ferroviaria.importaciones where linea = ${linea}
   order by listado, huella, id desc) i`;

/**
 * Lo que cierra la carga inicial, aparte del inventario congelado: los nombres de la línea, los ramales y las
 * estaciones; el km, los atributos y las coordenadas de las estaciones; los límites, los responsables, los ejes con sus
 * puntos fijos, la versión de cada situación (su causa y su acto), el cambio que respalda la condición legal de cada
 * paso a nivel, que decide si se expone a la multa (anexo IV 5.3.3), y la versión de cada segmento de las capas de la
 * vía, con el fundamento de su Clase de Vía recibida (contrato 9.6.7); y los archivos importados con su informe. De lo que tiene vigencia, lo que
 * rige el día del acta: una versión no se pisa (`proteger_historia`), así que alcanza con su id. Parte de esto se congela
 * desde T1-611 (nombres, estaciones de la concesión, límites, responsables y situaciones) y sigue contando acá entero,
 * también lo de más allá de un límite, que no se recibe. De las capas cuenta, en
 * lugar del id, lo que conserva la copia de una versión partida por un cambio posterior: su segmento, su cambio y lo que
 * dice. Una corrección que va y vuelve deja otro cambio. También las correcciones de las obras de arte y de las estaciones
 * (T1-420), que alcanzan a las de fuera de la concesión; su clave va solo si hay alguna, para que un acta registrada antes de que existieran se pueda
 * confirmar (T1-482). Lo dado de baja por mal cargado no cuenta (T1-514). Lo que no tiene ruta de carga ni de corrección (jurisdicciones, zonas, desvíos y otros activos) no
 * cuenta. Lleva nombres y queda en la auditoría, así que entra también el valor al azar del acta; una del formato 1 no lo tiene.
 */
export async function huellaDelResto(
  conexion: Conexion,
  linea: string,
  fecha: FechaCivil,
  sal: string | null,
): Promise<string> {
  const rige = sql`vigente_desde <= ${fecha}::date and (vigente_hasta is null or vigente_hasta > ${fecha}::date)`;
  const deLaLinea = sql`linea = ${linea}`;
  const deSusRamales = sql`ramal in (select id from red.ramales where linea = ${linea})`;
  const ids = (tabla: string, donde: ReturnType<typeof sql>) =>
    sql`(select jsonb_agg(id order by id) from ${sql.table(tabla)} where ${donde})`;
  const { rows } = await sql<{ resto: unknown }>`
    select jsonb_build_object(
      'linea', (select nombre from red.lineas where codigo = ${linea}),
      'ramales', (select jsonb_agg(jsonb_build_array(id, nombre) order by id) from red.ramales where ${deLaLinea}),
      'estaciones', (select jsonb_agg(jsonb_build_array(id, nombre) order by id) from red.estaciones where ${deSusRamales} and ${noDadoDeBaja("estacion", sql`estaciones.id`)}),
      'kmDeEstaciones', ${ids("red.km_de_estaciones", sql`${deSusRamales} and ${rige} and ${noDadoDeBaja("estacion", sql`estacion`)}`)},
      'puntos', ${ids("red_ferroviaria.puntos_de_la_red", sql`${deLaLinea} and ${noDadoDeBaja("estacion", sql`estacion_id`)}`)},
      'coordenadas', ${ids("red_ferroviaria.coordenadas_de_puntos", sql`${deLaLinea} and ${noDadoDeBaja("estacion", sql`estacion_id`)}`)},
      'limites', ${ids("red_ferroviaria.limites", sql`${deLaLinea} and ${rige} and baja_cambio_id is null`)},
      'responsables', ${ids("red_ferroviaria.responsables", sql`${deLaLinea} and ${rige} and anulada_cambio_id is null`)},
      'ejes', ${ids("red.ejes", sql`${deSusRamales} and ${rige}`)},
      'puntosFijos', ${ids("red.puntos_fijos", sql`${deSusRamales} and ${rige}`)},
      'situaciones', ${ids("red_ferroviaria.situaciones", sql`${deLaLinea} and ${rige}`)},
      'condicionesLegales', (select jsonb_agg(jsonb_build_array(paso_a_nivel_id, cambio_id) order by paso_a_nivel_id)
        from (select distinct on (v.paso_a_nivel_id) v.paso_a_nivel_id, v.cambio_id
                from ${CONDICIONES_REGISTRADAS} v
               where v.paso_a_nivel_id in (select id from red_ferroviaria.pasos_a_nivel where ${deLaLinea})
                 and ${noDadoDeBaja("paso-a-nivel", sql`v.paso_a_nivel_id`)}
                 and v.vigente_desde <= ${fecha}::date
               order by v.paso_a_nivel_id, v.vigente_desde desc, v.cambio_id desc) rige),
      'capas', (select jsonb_agg(jsonb_build_array(segmento_id, cambio_id, via, km_desde, km_hasta, valor) order by segmento_id)
                  from red_ferroviaria.segmentos_de_capa where ${deLaLinea} and ${rige} and reemplazada_por is null),
      'importaciones', (select jsonb_agg(jsonb_build_array(listado, huella, informe) order by listado, huella)
                          from ${informesPorArchivo(linea)})
    ) || coalesce((
      select jsonb_build_object('correccionesDeObrasDeArte', jsonb_agg(
               jsonb_build_array(rige.obra_de_arte_id, rige.campo, rige.cambio_id) order by rige.obra_de_arte_id, rige.campo))
        from (select distinct on (c.obra_de_arte_id, c.campo) c.obra_de_arte_id, c.campo, c.cambio_id
                from red_ferroviaria.correcciones_de_obras_de_arte c
               where c.obra_de_arte_id in (select id from red_ferroviaria.obras_de_arte where ${deLaLinea})
                 and ${noDadoDeBaja("obra-de-arte", sql`c.obra_de_arte_id`)}
                 and c.vigente_desde <= ${fecha}::date
               order by c.obra_de_arte_id, c.campo, c.vigente_desde desc, c.id desc) rige
      having count(*) > 0), '{}') || coalesce((
      select jsonb_build_object('correccionesDeEstaciones', jsonb_agg(
               jsonb_build_array(rige.estacion_id, rige.dato, rige.cambio_id) order by rige.estacion_id, rige.dato))
        from (select distinct on (c.estacion_id, c.dato) c.estacion_id, c.dato, c.cambio_id
                from (select estacion_id, 'atributos' as dato, cambio_id, vigente_desde, id
                        from red_ferroviaria.correcciones_de_puntos
                      union all
                      select estacion_id, 'posicion', cambio_id, vigente_desde, id
                        from red_ferroviaria.correcciones_de_posiciones) c
               where c.estacion_id in (select id from red.estaciones where ${deSusRamales})
                 and ${noDadoDeBaja("estacion", sql`c.estacion_id`)}
                 and c.vigente_desde <= ${fecha}::date
               order by c.estacion_id, c.dato, c.vigente_desde desc, c.id desc) rige
      having count(*) > 0), '{}') as resto`.execute(conexion);
  const resto = rows[0]?.resto;
  return huellaDeContenido(sal === null ? resto : { resto, sal });
}

type FotoDeLaRed = {
  cantidades: CantidadesDelInventario;
  pasosSinCondicionLegal: number;
  /** `null` si el acta es de un formato que no las lleva. */
  estacionesMasAllaDelLimite: EstacionMasAllaDelLimite[] | null;
  vacia: boolean;
  delInventario: string;
  delResto: string;
};

type ConQueSeCongela = { formato: number; omisiones: readonly Omision[]; sal: string | null; registrada: boolean };

/**
 * El mismo contenido que congela `registrarActaDeTdP`: la confirmación comprueba que la huella sea la misma. El de un acta
 * de antes de T1-611, con el formato que tenía: así se sabe si cambió la red, aunque ya no se confirme.
 */
async function loQueCongela(
  conexion: Conexion,
  { linea, fechaDelActa: fechaDeTdP, referenciaDelActa: acta }: DatosDelActa,
  { formato, omisiones, sal, registrada }: ConQueSeCongela,
): Promise<ContenidoDelInventarioDeInicio> {
  // La base exige el valor al azar en toda acta de este formato.
  if (formato === FORMATO_DEL_INVENTARIO && sal !== null) {
    return contenidoDelActa(conexion, { linea, fechaDeTdP, acta }, { omisiones, sal, registrada });
  }
  return { linea, fechaDeTdP, acta, elementos: await elementosDeLaRedALaFecha(conexion, { linea, fecha: fechaDeTdP }) };
}

const comoSeRegistro = (acta: FilaDelActa): ConQueSeCongela => ({
  formato: acta.formato,
  omisiones: acta.textos_omitidos,
  sal: acta.sal,
  registrada: true,
});

/** La red que rige el día del acta: cuántos elementos se congelan y las dos huellas que se comparan al confirmar. */
async function fotoDeLaRed(conexion: Conexion, acta: DatosDelActa, conQue: ConQueSeCongela): Promise<FotoDeLaRed> {
  const contenido = await loQueCongela(conexion, acta, conQue);
  const { elementos } = contenido;
  return {
    cantidades: contar(elementos),
    pasosSinCondicionLegal: elementos.filter((e) => "sinDato" in Object(e.atributos.condicionLegal)).length,
    estacionesMasAllaDelLimite: contenido.formato === undefined ? null : contenido.estacionesMasAllaDelLimite,
    vacia: elementos.length === 0,
    delInventario: huellaDeContenido(contenido),
    delResto: await huellaDelResto(conexion, acta.linea, acta.fechaDelActa, conQue.sal),
  };
}

const esLaRegistrada = (foto: FotoDeLaRed, acta: FilaDelActa) =>
  foto.delInventario === acta.huella_del_inventario && foto.delResto === acta.huella_del_resto;

// ---------------------------------------------------------------------------------------------------------------------
// Registrar

const leerBienes = (conexion: Conexion, deps: DependenciasDelActa, linea: string) =>
  deps.actaDeBienes?.(conexion, { empresa: deps.empresaConcesionaria, linea }) ?? Promise.resolve(null);

/** Lo que se controla antes de subir el PDF y otra vez al guardar: la línea, que no tenga acta y que haya red. */
async function exigirSinActa(
  conexion: Kysely<TablasDeEscritura>,
  deps: DependenciasDelActa,
  acta: DatosDelActa,
  conQue: ConQueSeCongela,
) {
  await exigirLinea(conexion, acta.linea);
  const inventario = await leerInventario(conexion, acta.linea);
  if (inventario) {
    throw inventarioDeInicioRegistrado(
      `${acta.linea} ya tiene su inventario de inicio (${inventario.acta}, TdP del ${inventario.fecha_de_tdp}): no se cambia`,
    );
  }
  const { rows } = await sql`
    select 1 from red_ferroviaria.actas_de_tdp where linea = ${acta.linea} and estado = 'pendiente'`.execute(conexion);
  if (rows.length > 0) throw actaPendiente(acta.linea);
  exigirLaDeBienes(acta, await leerBienes(conexion, deps, acta.linea));
  const foto = await fotoDeLaRed(conexion, acta, conQue);
  if (foto.vacia) throw inventarioDeInicioVacio(`${acta.linea} no tiene red que rija el ${acta.fechaDelActa}`);
  return foto;
}

/**
 * Registra el Acta de TdP de una línea y la deja pendiente de otra persona. El PDF entra en COMPLIANCE y no se borra:
 * todo se controla antes de subirlo, y su clave y su huella quedan auditadas antes, en una transacción aparte. Así, si
 * el pedido falla después, el archivo huérfano se encuentra en la auditoría (ADR 0002).
 */
export async function registrarActa(
  deps: DependenciasDelActa,
  usuario: Usuario,
  entrada: EntradaDelActa & { archivo?: PdfNuevo | null; omisiones?: readonly OmisionPedida[] },
): Promise<ActaDeTdP> {
  const { archivo, omisiones: pedidas, ...delActa } = entrada;
  exigirConcesionarioDeLaRed(usuario, deps.empresaConcesionaria);
  exigirTextosAdmitidos({ ...delActa, omisiones: pedidas });
  exigirEscrituraDeLaRed(usuario, deps.empresaConcesionaria, { linea: entrada.linea });
  const { datos, errores } = validarActa(delActa, fechaCivilEnArgentina(ahoraDe(deps)));
  const pdf = validarPdf(deps, archivo, "archivo", errores);
  if (!datos || !pdf || errores.length > 0) throw actaIncompleta(errores);
  const omisiones = validarOmisiones(pedidas);
  const sal = nuevaSal();
  const conQue = { formato: FORMATO_DEL_INVENTARIO, omisiones, sal, registrada: false };
  await exigirSinActa(deps.db, deps, datos, conQue);
  const almacen = almacenDeLasActas(deps);

  const { actor } = contextoDe(usuario);
  const clave = `red-ferroviaria/actas-de-tdp/${datos.linea}/${nuevoId("atp")}.pdf`;
  await deps.db.transaction().execute((trx) =>
    auditar<TablasDeEscritura>(trx, {
      actor,
      accion: "subir-pdf-del-acta-de-tdp",
      recurso: `red-ferroviaria.pdf-del-acta-de-tdp/${clave}`,
      despues: { linea: datos.linea, clave, huella: pdf.huella, tamano: pdf.contenido.length },
    }),
  );
  const guardado = await subirPdf(almacen, clave, pdf, []);

  const registrar = async (trx: Trx) => {
    await candadoDelActaDeTdP(datos.linea).execute(trx);
    const foto = await exigirSinActa(trx, deps, datos, conQue);
    const { rows } = await sql<FilaDelActa>`
      insert into red_ferroviaria.actas_de_tdp as a
             (linea, fecha_del_acta, referencia_del_acta, archivo_clave, archivo_version, archivo_huella, archivo_tamano,
              huella_del_inventario, huella_del_resto, registrada_por, registrada_en, formato, textos_omitidos,
              sal)
      values (${datos.linea}, ${datos.fechaDelActa}::date, ${datos.referenciaDelActa}, ${guardado.clave},
              ${guardado.version}, ${guardado.huella}, ${guardado.tamano}, ${foto.delInventario}, ${foto.delResto},
              ${actor}, ${ahoraDe(deps)}, ${FORMATO_DEL_INVENTARIO}, ${JSON.stringify(omisiones)}::jsonb,
              ${sal})
      returning ${COLUMNAS}`.execute(trx);
    const fila = rows[0] as FilaDelActa;
    const { cantidades, delInventario, delResto } = foto;
    await auditar<TablasDeEscritura>(trx, {
      actor,
      accion: "registrar-acta-de-tdp",
      recurso: recursoDelActa(fila.id),
      // De cada omisión, qué corrección y qué campo: el motivo es un texto libre y queda en el acta (Ley 25.326).
      despues: {
        ...datosDelEvento(fila),
        pdf: guardado,
        cantidades,
        delInventario,
        delResto,
        textosOmitidos: omisiones.map(sinMotivo),
      },
    });
    await publicar(trx, { ...EVENTOS_DE_RED_FERROVIARIA.actaDeTdPRegistrada, datos: datosDelEvento(fila) });
    return aActa(fila, usuario);
  };
  return sinCitarLaFila(deps.db.transaction().execute(registrar));
}

const sinMotivo = ({ correccionId, campo }: Omision) => ({ correccionId, campo });

/**
 * Los textos anteriores a una corrección que congelaría un acta con esa fecha, para que quien la registra elija si omite
 * alguno (Ley 25.326, arts. 4 y 9). Un texto anterior puede nombrar a una persona: solo los ve el concesionario con alcance
 * sobre la línea entera.
 */
export async function textosQueSePuedenOmitir(
  deps: DependenciasDelActa,
  usuario: Usuario,
  { linea, fechaDelActa }: { linea: string; fechaDelActa: FechaCivil },
): Promise<{ correcciones: TextoCorregido[] }> {
  exigirConcesionarioDeLaRed(usuario, deps.empresaConcesionaria);
  exigirEscrituraDeLaRed(usuario, deps.empresaConcesionaria, { linea });
  const { datos, errores } = validarActa(
    { linea, fechaDelActa, referenciaDelActa: "sin registrar" },
    fechaCivilEnArgentina(ahoraDe(deps)),
  );
  if (!datos) throw actaIncompleta(errores);
  await exigirLinea(deps.db, linea);
  return { correcciones: textosCorregidos(await redRecibidaALaFecha(deps.db, { linea, fecha: fechaDelActa })) };
}

// ---------------------------------------------------------------------------------------------------------------------
// Confirmar y descartar

/** El acta y que el usuario sea del concesionario con alcance sobre su línea entera. */
async function actaParaResponder(deps: DependenciasDelActa, usuario: Usuario, id: string): Promise<FilaDelActa> {
  exigirConcesionarioDeLaRed(usuario, deps.empresaConcesionaria);
  const acta = await leerActa(deps.db, id);
  exigirEscrituraDeLaRed(usuario, deps.empresaConcesionaria, { linea: acta.linea });
  if (acta.estado !== "pendiente") throw actaYaRespondida(acta.estado);
  return acta;
}

/** El PDF sigue en el almacén, en la versión registrada y con su huella. */
async function exigirPdfIntacto(almacen: Almacen, { clave, version, huella }: FilaDelActa): Promise<void> {
  const leido = await almacen.leer({ clave, version }).catch((error: unknown) => {
    // El almacén dice algo del archivo (no está, no da su huella) con un error de dominio; lo demás es que no respondió.
    throw error instanceof ErrorDeDominio ? pdfAlterado() : almacenSinRespuesta(error);
  });
  if (leido.huella !== huella) throw pdfAlterado();
}

/**
 * Confirma el acta y congela la red de la línea, sin vuelta atrás. Lo hace otra persona que la que la registró (403), con
 * el PDF intacto en el almacén, la red igual a la registrada y el acta igual a la del inventario inicial de bienes, si
 * ya se congeló (409). Desde ahí la carga inicial de la línea está cerrada.
 */
export async function confirmarActa(deps: DependenciasDelActa, usuario: Usuario, id: string): Promise<ActaDeTdP> {
  const registrada = await actaParaResponder(deps, usuario, id);
  const contexto = contextoDe(usuario);
  exigirOtraPersona(registrada.registrada_por, contexto.actor);
  if (registrada.formato !== FORMATO_DEL_INVENTARIO) throw actaDeUnFormatoAnterior(registrada.linea);
  if (!deps.actaDeBienes) throw sinControlDeBienes();
  await exigirPdfIntacto(almacenDeLasActas(deps), registrada);

  const confirmar = async (trx: Trx) => {
    await candadoDelActaDeTdP(registrada.linea).execute(trx);
    const acta = await leerPendiente(trx, id);
    const datos = datosDe(acta);
    exigirLaDeBienes(datos, await leerBienes(trx, deps, acta.linea));
    if (!esLaRegistrada(await fotoDeLaRed(trx, datos, comoSeRegistro(acta)), acta)) throw redCambiada(acta.linea);
    // El worker da de baja un paso a nivel sin este candado: si entra entre esta lectura y la que se congela, la huella
    // esperada tampoco lo deja congelar.
    const inventario = await registrarActaDeTdP(
      trx,
      {
        linea: acta.linea,
        fechaDeTdP: acta.fecha,
        acta: acta.referencia,
        omisiones: acta.textos_omitidos,
        ...(acta.sal === null ? {} : { sal: acta.sal }),
        huellaEsperada: acta.huella_del_inventario,
      },
      contexto,
      deps.reloj ?? relojDelSistema,
    );
    return responder(deps, trx, usuario, acta, { estado: "confirmada", inventarioId: inventario.inventarioId });
  };
  return sinCitarLaFila(deps.db.transaction().execute(confirmar));
}

/**
 * Descarta un acta pendiente con motivo: la rechaza otra persona o la retira quien la registró. No se borra, y la línea
 * puede registrar otra.
 */
export async function descartarActa(
  deps: DependenciasDelActa,
  usuario: Usuario,
  id: string,
  entrada: { motivo?: unknown },
): Promise<ActaDeTdP> {
  const { linea } = await actaParaResponder(deps, usuario, id);
  exigirTextosAdmitidos(entrada);
  const motivo = motivoDelDescarte(entrada.motivo);
  const descartar = async (trx: Trx) => {
    await candadoDelActaDeTdP(linea).execute(trx);
    const acta = await leerPendiente(trx, id);
    const descartada = await responder(deps, trx, usuario, acta, { estado: "descartada", motivo });
    await publicar(trx, { ...EVENTOS_DE_RED_FERROVIARIA.actaDeTdPDescartada, datos: datosDelEvento(acta) });
    return descartada;
  };
  return sinCitarLaFila(deps.db.transaction().execute(descartar));
}

type Respuesta = { estado: "confirmada"; inventarioId: string } | { estado: "descartada"; motivo: string };

async function responder(
  deps: DependenciasDelActa,
  trx: Trx,
  usuario: Usuario,
  acta: FilaDelActa,
  respuesta: Respuesta,
): Promise<ActaDeTdP> {
  const { actor } = contextoDe(usuario);
  const inventarioId = respuesta.estado === "confirmada" ? respuesta.inventarioId : null;
  const motivo = respuesta.estado === "descartada" ? respuesta.motivo : null;
  const { rows } = await sql<FilaDelActa>`
    update red_ferroviaria.actas_de_tdp a
       set estado = ${respuesta.estado}, respondida_por = ${actor}, respondida_en = ${ahoraDe(deps)},
           inventario_id = ${inventarioId}::bigint, motivo_del_descarte = ${motivo}
     where a.id = ${acta.id}::bigint
    returning ${COLUMNAS}`.execute(trx);
  await auditar<TablasDeEscritura>(trx, {
    actor,
    accion: respuesta.estado === "confirmada" ? "confirmar-acta-de-tdp" : "descartar-acta-de-tdp",
    recurso: recursoDelActa(acta.id),
    antes: { estado: acta.estado },
    despues: { ...respuesta, linea: acta.linea },
  });
  return aActa(rows[0] as FilaDelActa, usuario);
}

// ---------------------------------------------------------------------------------------------------------------------
// Lecturas

/** Lo que se congelaría al confirmar un acta pendiente, para mirarlo antes. */
export type LoQueSeCongela = {
  cantidades: CantidadesDelInventario;
  /**
   * Las estaciones de los ramales de la línea que están más allá de un límite: no cuentan como recibidas, y si alguna está
   * ahí por un km mal cargado, hay que descartar el acta y cargarla bien antes de confirmar. `null` en un acta de un formato anterior.
   */
  estacionesMasAllaDelLimite: EstacionMasAllaDelLimite[] | null;
  /** La red ya no es la que se registró: confirmar respondería 409. */
  cambioLaRed: boolean;
  /** Filas de los listados del pliego que se cargaron observadas o no se cargaron: cada archivo cuenta una sola vez. */
  filas: { observadas: number; rechazadas: number };
  importaciones: ResumenDeImportacion[];
  /**
   * Lo que se congelaría sin dato el día del acta: PaN, OdA y km de las capas de la vía. Los de superestructura son de la
   * red operativa (REQ-RED-011); los otros tres, de todos los tramos que se congelan (contrato 9.6.7).
   */
  sinDato: {
    kmDeClaseRecibida: number;
    kmDeVelocidad: number;
    kmDeCargaPorEje: number;
    kmDeSuperestructura: number;
    pasosANivel: number;
    /** PaN que se congelarían sin condición legal: ni autorizados ni no autorizados (anexo IV 5.3.3). */
    pasosSinCondicionLegal: number;
    obrasDeArte: number;
  };
  /** Contra el inventario inicial de bienes; `sin-conexion` si la API no lo puede leer: confirmar respondería 503. */
  actaDeBienes: ReturnType<typeof contraBienes> | "sin-conexion";
};

export type FiltroDeActas = { linea?: string; estado?: EstadoDelActa; limite?: number; cursor?: string };

/** Un acta es de una línea entera: la ve quien la tiene en su alcance sin restricción de ramal. */
const visibles = (usuario: Usuario) => condicionDeAlcance(alcanceDeLaRed(usuario), { linea: "linea" }).enAlias("a");

/** Las actas de TdP de las líneas que el usuario ve, de la más nueva a la más vieja, también las descartadas. */
export async function actasDelUsuario(
  conexion: Conexion,
  usuario: Usuario,
  filtro: FiltroDeActas,
): Promise<{ actas: ActaDeTdP[]; siguiente: string | null }> {
  const limite = limiteDeListado(filtro.limite);
  const { rows } = await sql<FilaDelActa>`
    select ${COLUMNAS} from red_ferroviaria.actas_de_tdp a
     where ${visibles(usuario)}
       and ${filtro.linea === undefined ? sql`true` : sql`a.linea = ${filtro.linea}`}
       and ${filtro.estado === undefined ? sql`true` : sql`a.estado = ${filtro.estado}`}
       and ${filtro.cursor === undefined ? sql`true` : sql`a.id < ${idDelCursor(filtro.cursor)}::bigint`}
     order by a.id desc
     limit ${limite + 1}`.execute(conexion);
  const actas = rows.slice(0, limite).map((f) => aActa(f, usuario));
  const ultima = actas.at(-1);
  return { actas, siguiente: rows.length > limite && ultima ? aCursor([ultima.actaId]) : null };
}

async function actaVisible(conexion: Conexion, usuario: Usuario, id: string): Promise<FilaDelActa> {
  const { rows } = await sql<FilaDelActa>`
    select ${COLUMNAS} from red_ferroviaria.actas_de_tdp a
     where a.id = ${id}::bigint and ${visibles(usuario)}`.execute(conexion);
  if (!rows[0]) throw noEncontrado("Acta de Toma de Posesión", id);
  return rows[0];
}

/**
 * Un acta y, si está pendiente, lo que se va a congelar y lo que el día del acta está en km que no son de ningún tramo
 * (T1-508). Eso es un aviso: no frena la confirmación ni entra en las huellas. Va a la fecha del acta y no a la de hoy porque
 * es la red que se congela.
 */
export async function actaDelUsuario(
  deps: DependenciasDelActa,
  usuario: Usuario,
  id: string,
): Promise<
  ActaDeTdP & {
    /** Los textos anteriores a una corrección que no se congelan; el motivo, solo para el concesionario. */
    textosOmitidos: (Omit<Omision, "motivo"> & { motivo?: string })[];
    seCongela: LoQueSeCongela | null;
    fueraDeTramo: FueraDeTramo[] | null;
  }
> {
  const fila = await actaVisible(deps.db, usuario, id);
  const delConcesionario = esDelConcesionario(usuario, deps.empresaConcesionaria);
  const textosOmitidos = delConcesionario ? fila.textos_omitidos : fila.textos_omitidos.map(sinMotivo);
  const acta = { ...aActa(fila, usuario), textosOmitidos };
  if (fila.estado !== "pendiente") return { ...acta, seCongela: null, fueraDeTramo: null };
  const { linea, fecha } = fila;
  const foto = await fotoDeLaRed(deps.db, datosDe(fila), comoSeRegistro(fila));
  const { importaciones } = await importacionesDelUsuario(deps.db, usuario, { linea, limite: 500 });
  const sinDato = await sinDatoParaRelevar(deps.db, usuario, { fecha, linea });
  const { rows } = await sql<{ observadas: number; rechazadas: number }>`
    select coalesce(sum((informe->'filas'->>'observadas')::int), 0)::int as observadas,
           coalesce(sum((informe->'filas'->>'rechazadas')::int), 0)::int as rechazadas
      from ${informesPorArchivo(linea)}`.execute(deps.db);
  return {
    ...acta,
    seCongela: {
      cantidades: foto.cantidades,
      estacionesMasAllaDelLimite: foto.estacionesMasAllaDelLimite,
      cambioLaRed: !esLaRegistrada(foto, fila),
      filas: rows[0] ?? { observadas: 0, rechazadas: 0 },
      importaciones,
      sinDato: {
        ...(await kmSinDatoDeLasCapas(deps.db, { linea, fecha })),
        kmDeSuperestructura: sinDato.superestructura.find((s) => s.linea === linea)?.km ?? 0,
        pasosANivel: sinDato.pasosANivel.length,
        pasosSinCondicionLegal: foto.pasosSinCondicionLegal,
        obrasDeArte: sinDato.obrasDeArte.length,
      },
      actaDeBienes: deps.actaDeBienes
        ? contraBienes(datosDe(fila), await leerBienes(deps.db, deps, linea))
        : "sin-conexion",
    },
    fueraDeTramo: await fueraDeTramoALaFecha(deps.db, { linea, fecha }),
  };
}

/** Cuánto vale el enlace al PDF del acta. */
const SEGUNDOS_DEL_ENLACE = 300;

/**
 * Un enlace de vida corta al PDF del acta, para que lo mire quien la confirma. El PDF nombra a quienes firmaron: es solo
 * para el concesionario con alcance sobre la línea entera, y cada enlace queda auditado antes de entregarlo (Ley 25.326):
 * quién lo pidió y qué archivo, nunca la URL. Si la auditoría falla, no se entrega.
 */
export async function pdfDelActa(
  deps: DependenciasDelActa,
  usuario: Usuario,
  id: string,
): Promise<{ url: string; expiraEnSegundos: number }> {
  exigirConcesionarioDeLaRed(usuario, deps.empresaConcesionaria);
  const { id: actaId, clave, version } = await actaVisible(deps.db, usuario, id);
  const almacen = almacenDeLasActas(deps);
  const url = await almacen.urlFirmada({ clave, version, expiraEnSegundos: SEGUNDOS_DEL_ENLACE });
  const urlVenceEn = new Date(ahoraDe(deps).getTime() + SEGUNDOS_DEL_ENLACE * 1000).toISOString();
  await deps.db.transaction().execute((trx) =>
    auditar<TablasDeEscritura>(trx, {
      actor: contextoDe(usuario).actor,
      accion: "pedir-enlace-al-pdf-del-acta-de-tdp",
      recurso: recursoDelActa(actaId),
      despues: { clave, version, urlVenceEn },
    }),
  );
  return { url, expiraEnSegundos: SEGUNDOS_DEL_ENLACE };
}
