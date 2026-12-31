// Lo que corre el worker de cada módulo, uno por entrada: su nombre y las fábricas de sus handlers de eventos
// (`Suscriptor` de @crm/eventos), de sus tareas programadas y de sus trabajos a demanda, con los puertos que piden. Los puertos los arma
// composicion.ts (ADR 0009 §2), el único lugar que conoce la implementación de un módulo; acá solo se elige qué recibe
// cada fábrica. Cada fábrica devuelve la lista que exporta el `./worker` del módulo (más las de sus fábricas con
// configuración): un suscriptor o una tarea que el módulo agregue después queda registrado sin tocar este archivo.
// Un módulo se registra una vez.
import { suscriptores as suscriptoresDeAcceso, tareas as tareasDeAcceso } from "@crm/acceso/worker";
import { crearSuscriptoresDeAmbiente, crearTareasDeAmbiente, tareas as tareasDeAmbiente } from "@crm/ambiente/worker";
import type { Almacen } from "@crm/archivos";
import { AuditoriaOcupada } from "@crm/auditoria";
import {
  crearTareaDeConciliarFotos,
  crearTareaDeConciliarPdfsDelActa,
  crearTareasDeBienes,
  suscriptores as suscriptoresDeBienes,
} from "@crm/bienes/worker";
import type { Suscriptor } from "@crm/eventos";
import {
  crearTareaDeVencimiento,
  suscriptores as suscriptoresDeExportacion,
  type TareaDeExportacion,
  type TrabajosDeExportacion,
  tareas as tareasDeExportacion,
} from "@crm/exportacion/worker";
import type { Reloj } from "@crm/nucleo";
import { suscriptores as suscriptoresDePeaje, tareas as tareasDePeaje } from "@crm/peaje/worker";
import type { ConsultasDeRed } from "@crm/red-ferroviaria/contratos";
import {
  suscriptores as suscriptoresDeRedFerroviaria,
  tareas as tareasDeRedFerroviaria,
} from "@crm/red-ferroviaria/worker";
import { crearTareasDeStc, suscriptores as suscriptoresDeStc } from "@crm/stc/worker";
import {
  type ConfiguracionDeTareas as ConfiguracionDeTareasDeSucesos,
  crearTareaDeMedidasVencidas,
  crearTareaDePartesSinEnviar,
  crearTareaDeRelojesDelSuceso,
  crearTareaDeRemisionDelRegistro,
  crearTareasDeSucesos,
  suscriptores as suscriptoresDeSucesos,
  tareas as tareasDeSucesos,
} from "@crm/sucesos/worker";
import { crearTareasDeTrafico, suscriptores as suscriptoresDeTrafico } from "@crm/trafico/worker";
import type { ConcesionDelWorker } from "./configuracionDeLosModulos.ts";
import {
  crearTrabajoDeExportacionCompleta,
  type DependenciasDeExportacionCompleta,
} from "./exportacion/exportacionCompleta.ts";
import {
  LO_QUE_DURAN_LOS_REINTENTOS_MS,
  REINTENTOS_DE_UNA_VEZ_POR_DIA,
  type TareaProgramada,
  ZONA_HORARIA_POR_DEFECTO,
} from "./tareas.ts";
import type { TrabajoADemanda } from "./trabajos.ts";

/** Lo que el punto de composición pone a disposición de las fábricas. */
export type Puertos = {
  concesion: ConcesionDelWorker;
  /** `AAAA-MM-DD`: el día de la toma de posesión en la Argentina, para los módulos que cuentan en fechas civiles. */
  diaDeLaTomaDePosesion: string;
  /** La hora con la que corren las tareas de STC y de tráfico; las de los demás módulos leen el reloj del sistema. */
  reloj: Reloj;
  /** Lecturas de la red ferroviaria (ADR 0009 §2): la implementación la arma composicion.ts. */
  consultasDeRed: ConsultasDeRed;
  /**
   * El almacén de evidencias (ADR 0002), el mismo bucket que usa la API. El worker lo usa solo para consultar y leer lo
   * que la API subió (conciliar las cargas que quedaron pendientes): nunca sube ni borra.
   */
  almacen: Almacen;
  /**
   * Bytes de un archivo que acepta el almacén: `configuracion.archivos.tamanoMaximo` (`ARCHIVOS_TAMANO_MAXIMO_MB`), la
   * misma variable con que la API acepta los PDF del acta (T1-409).
   */
  tamanoMaximoDeArchivo: number;
  /**
   * Lo que necesita el trabajo `exportacion.completa` (ADR 0015): la credencial de `crm_exportacion` y el almacén de
   * exportaciones. `null` fuera de producción si falta su configuración: el trabajo no se registra.
   */
  exportacion: DependenciasDeExportacionCompleta | null;
  /** Los trabajos de un pedido de exportación en pg-boss (T1-267): lo que mira el barrido antes de darlo por fallido. */
  trabajosDelPedido: TrabajosDeExportacion;
};

export type ModuloDelWorker = {
  /** Nombre del módulo: toda tarea y todo suscriptor suyo se llama `<nombre>.<proposito>`. */
  nombre: string;
  suscriptores?(puertos: Puertos): readonly Suscriptor[];
  tareas?(puertos: Puertos): readonly TareaProgramada[];
  // biome-ignore lint/suspicious/noExplicitAny: cada trabajo tiene su payload; el worker lo valida con su esquema.
  trabajos?(puertos: Puertos): readonly TrabajoADemanda<any>[];
};

export const modulos: readonly ModuloDelWorker[] = [
  {
    nombre: "red-ferroviaria",
    suscriptores: () => suscriptoresDeRedFerroviaria,
    tareas: () => tareasDeRedFerroviaria,
  },
  {
    nombre: "sucesos",
    suscriptores: () => suscriptoresDeSucesos,
    tareas: ({ concesion }) => {
      const configuracion = configuracionDeTareasDeSucesos(concesion);
      return [
        ...tareasDeSucesos,
        // Contrato 7.6.2.3 y 7.6.2.4: los relojes del plan de respuesta. Corre una vez por día, y lo que un intento no avisó
        // sale en el siguiente con el estado de ese momento: el aviso guarda la hora en que salió, así que lee el reloj del
        // sistema también en un reintento (T1-667). Lo mismo la remisión del registro, abajo.
        ...crearTareasDeSucesos(configuracion).map(unaVezPorDia),
        // Técnico 8.3.1 y contrato 24.3.1: restitución, restablecimiento y hecho relevante avisan a la hora 18 y al
        // vencer las 24 h (T1-27).
        crearTareaDeRelojesDelSuceso(configuracion),
        // Técnico 8.2.1 y 8.3.5, contrato 7.6.3.1 y 7.6.4.4: la medida correctiva vencida sin cumplir avisa una vez
        // (T1-30).
        crearTareaDeMedidasVencidas(configuracion),
        // SO-PE-001 V.1.5 y V.1.12 (anexo 1 del técnico): el día sin parte diario enviado a la CNRT deja una alerta
        // (REQ-SUC-018; T1-145).
        crearTareaDePartesSinEnviar(configuracion),
        // Técnico 8.4.1 y contrato 7.6.5.1: el registro semestral se remite a la CNRT; avisa por vencer y vencido
        // (REQ-SUC-014; T1-145).
        unaVezPorDia(crearTareaDeRemisionDelRegistro(configuracion)),
      ];
    },
  },
  {
    nombre: "bienes",
    suscriptores: () => suscriptoresDeBienes,
    // `crearTareasDeBienes` ya incluye las `tareas` del módulo. Contrato 5.2.1 inc. 1 y PBCG 3.2.2.2: el informe
    // conjunto vence a los 120 días de la firma del contrato y avisa 30 días antes (REQ-BIE-003; T1-208).
    tareas: ({ concesion, almacen, tamanoMaximoDeArchivo }) => [
      ...crearTareasDeBienes({ firmaDelContrato: concesion.firmaDelContrato }),
      // Contrato 6.3.5: cada hora cierra las fotos de observaciones cuya subida se cortó (REQ-BIE-005; T1-207). Sin
      // reintentos: si alguna foto falla, la corrida termina `failed` y el reintento es la de la hora siguiente.
      { ...crearTareaDeConciliarFotos({ almacen }), reintentos: 0 },
      // Contrato 5.4.2: cada hora marca los PDF del acta del inventario inicial cuya carga se cortó (REQ-BIE-006;
      // T1-218). Sin reintentos: cada corrida suma las lecturas vencidas de un PDF y alerta a la tercera, y un
      // reintento en el acto las contaría dentro de la misma hora. Con el tope de la API; sin él, bienes usa 50 MiB
      // (T1-409). Un archivo que no pasa el tope se baja y se decide por su huella; uno más grande que el tope y que el
      // PDF registrado queda `huella-distinta` sin bajarlo.
      { ...crearTareaDeConciliarPdfsDelActa({ almacen, tamanoMaximoDeArchivo }), reintentos: 0 },
    ],
  },
  {
    nombre: "ambiente",
    // `crearSuscriptoresDeAmbiente` ya incluye los `suscriptores` del módulo; `crearTareasDeAmbiente`, no.
    suscriptores: ({ concesion }) => crearSuscriptoresDeAmbiente({ concesion: fechasDe(concesion) }),
    tareas: ({ concesion }) => [
      ...tareasDeAmbiente,
      // El SGAS lo presenta la concesionaria: su reloj corre aunque no haya cargado ninguna versión.
      ...crearTareasDeAmbiente({ concesion: fechasDe(concesion), empresasConSgas: [concesion.empresa] }),
    ],
  },
  { nombre: "peaje", suscriptores: () => suscriptoresDePeaje, tareas: () => tareasDePeaje },
  { nombre: "acceso", suscriptores: () => suscriptoresDeAcceso, tareas: () => tareasDeAcceso },
  {
    nombre: "exportacion",
    suscriptores: () => suscriptoresDeExportacion,
    // `exportacion.vencer-pedidos` (T1-149) corre siempre, con la credencial del worker.
    tareas: ({ trabajosDelPedido }) => tareasDeExportacionCon(trabajosDelPedido),
    // Técnico 9.2.6 y ADR 0015/0016: la exportación completa, encolada por `exportacion.pedido-aprobado` (T1-126). Lee
    // con `crm_exportacion`: sin su configuración (solo fuera de producción) no se registra.
    trabajos: ({ exportacion }) => (exportacion ? [crearTrabajoDeExportacionCompleta(exportacion)] : []),
  },
  // REQ-STC-002 (los 90 y 30 días son un umbral propio): avisa antes de que venza la licencia o el contrato del sistema
  // conectado y, vencido, cada día hábil. Con los datos de la concesión, también la línea que llega a la TdP sin un
  // sistema que pueda operar (umbral propio de 30 y 7 días). Contrato 7.7.2: licencias vigentes; 5.2.1 inc. 7: el
  // sistema de cada línea se decide en la transición (T1-85, T1-389).
  {
    nombre: "stc",
    suscriptores: () => suscriptoresDeStc,
    tareas: (puertos) => conLaFechaEnQueTeniaQueSalir(crearTareasDeStc, puertos),
  },
  // REQ-TRA-002 (los 30 y 7 días son un umbral propio): avisa antes del día 120 y de la TdP si falta la comunicación a
  // la AC. Contrato 5.2.2 inc. 2: comunicarla; PBCG 3.2.11: transición de hasta 120 días. Cada
  // línea de la concesión avisa aunque no haya cargado su decisión, con las fechas de la configuración (T1-389); las
  // decisiones de otra empresa siguen con las suyas.
  {
    nombre: "trafico",
    suscriptores: () => suscriptoresDeTrafico,
    tareas: (puertos) => conLaFechaEnQueTeniaQueSalir(crearTareasDeTrafico, puertos),
  },
];

/**
 * La tarea que corre una vez por día, con reintentos que esperan (T1-667) y la corrida que se perdió con el worker apagado
 * (T1-688). Las que corren cada hora o dos veces por día siguen con los suyos: la corrida siguiente recupera lo que faltó.
 */
const unaVezPorDia = <T extends TareaProgramada>(tarea: T) => ({
  ...tarea,
  ...REINTENTOS_DE_UNA_VEZ_POR_DIA,
  recuperaLaPerdida: true,
});

/** El día en la Argentina: el de los plazos. */
const DIA_EN_LA_ARGENTINA = new Intl.DateTimeFormat("en-CA", { timeZone: ZONA_HORARIA_POR_DEFECTO });

/**
 * Los avisos diarios de STC y de tráfico con la fecha del día en que tenían que salir, aunque el reintento caiga al día
 * siguiente (T1-667). Contrato 7.7.2 y 5.2.1 inc. 7: lo vencido se avisa por día hábil, y un viernes que se reintenta el
 * sábado se perdería. El módulo toma la hora del reloj con que se arma: en cada intento se arma con la hora en que tenía que
 * salir.
 *
 * Si el worker estuvo apagado y corre recién otro día, avisa **primero** lo de hoy y después lo de aquel día (T1-688): un
 * umbral se guarda una sola vez, y así dice los días que faltan de verdad. Lo que ya salió no se repite.
 */
function conLaFechaEnQueTeniaQueSalir(
  crear: (datos: ReturnType<typeof concesionDeLosAvisos>) => readonly TareaProgramada[],
  puertos: Puertos,
): TareaProgramada[] {
  const datos = concesionDeLosAvisos(puertos);
  return crear(datos).map((tarea, i) => ({
    ...unaVezPorDia(tarea),
    async manejar(contexto) {
      const correrComoSiFuera = async (hora: Date) => {
        const deEseDia = crear({ ...datos, reloj: { ahora: () => hora } })[i];
        // La fábrica devuelve siempre las mismas: una corrida que no avisa nada no puede pasar por terminada.
        if (!deEseDia) throw new Error(`La fábrica no volvió a armar la tarea ${tarea.nombre}`);
        await deEseDia.manejar(contexto);
      };
      const ahora = puertos.reloj.ahora();
      const teniaQueSalir = new Date(ahora.getTime() - contexto.atrasoMs);
      const esDeOtroDia = DIA_EN_LA_ARGENTINA.format(teniaQueSalir) !== DIA_EN_LA_ARGENTINA.format(ahora);
      // Un reintento que solo cruza la medianoche es la corrida de ayer: la de hoy sale a su hora (T1-667).
      if (!esDeOtroDia || contexto.atrasoMs <= LO_QUE_DURAN_LOS_REINTENTOS_MS) return correrComoSiFuera(teniaQueSalir);

      let deHoy: { error: unknown } | undefined;
      try {
        await correrComoSiFuera(ahora);
      } catch (error) {
        // Con la auditoría ocupada se reintenta todo: si se soltara justo ahora, un umbral saldría con los días de antes.
        if (error instanceof AuditoriaOcupada) throw error;
        // Una línea que falla siempre no puede cortar lo de aquel día en las demás (T1-684).
        deHoy = { error };
      }
      await correrComoSiFuera(teniaQueSalir);
      if (deHoy) throw deHoy.error;
    },
  }));
}

/**
 * Las tareas de exportación con el vencimiento armado con pg-boss (técnico 9.2.6; T1-267). La lista del módulo trae el
 * suyo con el puerto transitorio «sin trabajo», que fallaría un pedido con su trabajo todavía en la cola: se reemplaza.
 * Corre una vez por día y compara plazos con la hora del momento, también en un reintento (T1-667).
 */
function tareasDeExportacionCon(trabajos: TrabajosDeExportacion): TareaDeExportacion[] {
  const vencimiento = unaVezPorDia(crearTareaDeVencimiento({ trabajos }));
  return [...tareasDeExportacion.filter((t) => t.nombre !== vencimiento.nombre), vencimiento];
}

/**
 * Lo que reciben las fábricas de STC y de tráfico: lo mismo las dos, para que los avisos de una línea cuenten desde las
 * mismas fechas. Tampoco se les pasa un calendario: las dos usan los días hábiles administrativos de `@crm/plazos`.
 */
function concesionDeLosAvisos({ concesion, diaDeLaTomaDePosesion, reloj }: Puertos) {
  const { empresa, lineas, firmaDelContrato } = concesion;
  return { empresa, lineas, firmaDelContrato, tomaDePosesion: diaDeLaTomaDePosesion, reloj };
}

/** La configuración de la concesión que reciben todas las fábricas de tareas de sucesos: la misma para cada una. */
function configuracionDeTareasDeSucesos(concesion: ConcesionDelWorker): ConfiguracionDeTareasDeSucesos {
  return {
    concesion: {
      tomaDePosesion: concesion.tomaDePosesion,
      finDeConcesion: concesion.finDeConcesion,
      // Contrato 7.6.2: la concesionaria tiene PRE en cada línea; sus relojes corren desde la TdP aunque no haya
      // cargado nada todavía.
      obligadasAlPlan: concesion.lineas.map((linea) => ({ empresa: concesion.empresa, linea })),
    },
  };
}

function fechasDe({ tomaDePosesion, finDeConcesion }: ConcesionDelWorker) {
  return { tomaDePosesion, finDeConcesion };
}
