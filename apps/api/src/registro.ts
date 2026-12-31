// Módulos que monta la API, uno por entrada: su nombre, el prefijo de sus rutas y la fábrica del plugin que exporta
// su `http/`, con los puertos que pide. Los puertos los arma composicion.ts (ADR 0009 §2), el único lugar que conoce
// la implementación de un módulo; acá solo se eligen los que recibe cada fábrica. Toda ruta declara
// `config.permiso` (ADR 0004) y queda bajo el prefijo de su módulo, o la API no arranca. Un módulo se monta una vez:
// sus tareas siguientes solo suman rutas a su plugin.
import { crearPluginDeAcceso } from "@crm/acceso/http";
import { crearPluginDeAmbiente } from "@crm/ambiente/http";
import type { Almacen } from "@crm/archivos";
import { crearPluginDeBienes } from "@crm/bienes/http";
import type { Kysely } from "@crm/db";
import { type AlmacenDeExportaciones, crearPluginDeExportacion } from "@crm/exportacion/http";
import type { Reloj } from "@crm/nucleo";
import { crearPluginDePeaje } from "@crm/peaje/http";
import type { ConsultasDeRed, LeerActaConfirmadaDeLaRed, LeerActaDeBienes } from "@crm/red-ferroviaria/contratos";
import { crearPluginDeRedFerroviaria } from "@crm/red-ferroviaria/http";
import { crearPluginDeStc } from "@crm/stc/http";
import { crearPluginDeSucesos } from "@crm/sucesos/http";
import { crearPluginDeTrafico } from "@crm/trafico/http";
import type { FastifyPluginAsync } from "fastify";
import { crearRutasDeAvisosDeOperacion } from "./avisosDeOperacion.ts";
import type { ConcesionDeLaApi } from "./configuracionDeLosModulos.ts";

/**
 * Lo que la red ferroviaria toma de la concesión: la toma de posesión como fecha civil `AAAA-MM-DD` (clase meta de la
 * ficha, técnico 26.2.6) y la empresa concesionaria, responsable por defecto de cada km. composicion.ts la arma una vez
 * y la usa para el puerto y para el plugin, así las dos lecturas de la red coinciden. STC recibe la misma toma de
 * posesión para sus avisos (T1-396).
 */
export type ConcesionDeLaRed = { tomaDePosesion: string; empresaConcesionaria: string };

/** Lo que el punto de composición pone a disposición de las fábricas. */
export type Puertos = {
  /** La base única, tipada con las tablas del módulo que la pide (todas comparten el pool de la API). */
  db<Tablas>(): Kysely<Tablas>;
  /**
   * Almacén con bloqueo de objetos (`@crm/archivos`), uno solo para toda la API: las evidencias de ambiente y de
   * sucesos (técnico 8.3.4), las fotos y los PDF de bienes (contrato 6.3.5), las constancias de tráfico y, de red
   * ferroviaria, el PDF del Acta de TdP (contrato 5.4.2) y las actas de conformidad de las correcciones del informe
   * inicial, con sus constancias de envío (contrato 6.1.4 a 6.1.6; ADR 0017, A + D).
   */
  almacen: Almacen;
  /**
   * Bytes de un archivo que acepta el almacén: `configuracion.archivos.tamanoMaximo` (`ARCHIVOS_TAMANO_MAXIMO_MB`), la
   * misma configuración del único `crearAlmacen`. El puerto `Almacen` no lo expone; con esto, el `bodyLimit` de las
   * rutas de bienes, sucesos y red ferroviaria que suben archivos coincide con lo que acepta `subir` (T1-129, T1-135,
   * T1-136, T1-440). Ambiente no cambia su `bodyLimit`: lo usa para mirar todas las fotos antes de subir (T1-677).
   */
  tamanoMaximoDeArchivo: number;
  /**
   * Almacén de exportaciones (ADR 0015): el de `@crm/archivos` con la forma del puerto del módulo de exportación. Solo
   * para la descarga de la exportación completa: el almacén común nunca firma una clave `exportaciones/*`.
   */
  almacenDeExportaciones: AlmacenDeExportaciones;
  concesion: ConcesionDeLaApi;
  /** El reloj del sistema: los vencimientos de la exportación (la URL firmada, el archivo) se cuentan con él. */
  reloj: Reloj;
  concesionDeLaRed: ConcesionDeLaRed;
  /** Lecturas de la red ferroviaria (ADR 0009 §2): la implementación la arma composicion.ts. */
  consultasDeRed: ConsultasDeRed;
  /**
   * El acta con que bienes congeló su inventario inicial, por empresa y línea (contrato 5.4.2; ADR 0009 §2). El puerto lo
   * declara la red, que no puede importar bienes; la implementación, de bienes, la elige composicion.ts.
   */
  actaDeBienes: LeerActaDeBienes;
  /**
   * El sentido inverso: el Acta de TdP con que se congeló la red de una línea, sin empresa (contrato 5.4.1 y 5.4.2). La
   * lectura toma el candado de la confirmación, así que va dentro de la transacción de bienes (T1-453).
   */
  actaDeLaRed: LeerActaConfirmadaDeLaRed;
};

export type ModuloDeLaApi = {
  nombre: string;
  /** Toda ruta del módulo empieza con este prefijo. */
  prefijo: `/${string}`;
  plugin(puertos: Puertos): FastifyPluginAsync;
};

export const modulos: readonly ModuloDeLaApi[] = [
  {
    nombre: "red-ferroviaria",
    prefijo: "/red",
    // El PDF del Acta de TdP (REQ-RED-022; contrato 5.4.2), las actas de conformidad de las correcciones del informe
    // inicial y sus constancias de envío (REQ-RED-023; contrato 6.1.4 a 6.1.6) van al almacén común: sin él, cargarlos
    // responde 503 `almacen-no-configurado`. El tamaño máximo acota el cuerpo de la ruta que recibe el acta: sin él
    // quedaba en 1 MiB. Con el acta de bienes, confirmar compara y congela la red; sin ella responde 503 (T1-440).
    plugin: ({ db, almacen, tamanoMaximoDeArchivo, concesionDeLaRed, actaDeBienes }) =>
      crearPluginDeRedFerroviaria({
        db: db(),
        almacen,
        tamanoMaximoDeArchivo,
        actaDeBienes,
        ...concesionDeLaRed,
      }),
  },
  {
    nombre: "sucesos",
    prefijo: "/sucesos",
    // Las evidencias van al almacén común (REQ-SUC-010; técnico 8.3.4): sin él, cargarlas responde 503
    // `almacen-no-configurado`. El tamaño máximo acota el cuerpo de las rutas que las cargan (T1-129).
    plugin: ({ db, almacen, tamanoMaximoDeArchivo, concesion, consultasDeRed }) =>
      crearPluginDeSucesos({ db: db(), almacen, tamanoMaximoDeArchivo, concesion, consultasDeRed }),
  },
  {
    nombre: "bienes",
    prefijo: "/bienes",
    // Las fotos de las observaciones (REQ-BIE-005; contrato 6.3.5) y los PDF de las actas del módulo van al almacén
    // común, con el mismo tamaño máximo que acepta `subir` (T1-135): sin él, cargarlos responde 503.
    // Con el acta de la red, el inventario inicial no se congela con otra que la confirmada en la línea (REQ-BIE-006;
    // contrato 5.4.2). Bienes todavía la deja opcional: sin ella congelaría sin comparar (T1-458).
    plugin: ({ db, almacen, tamanoMaximoDeArchivo, consultasDeRed, actaDeLaRed }) =>
      crearPluginDeBienes({ db: db(), almacen, tamanoMaximoDeArchivo, consultasDeRed, actaDeLaRed }),
  },
  {
    nombre: "ambiente",
    prefijo: "/ambiente",
    // Las fotos y los documentos van al almacén común, que no deja borrar: con su mismo tamaño máximo, un punto o un
    // pasivo con una foto que lo pasa se rechaza antes de subir las demás (REQ-PLA-003; Ley 25.326, art. 9; T1-677).
    // En las otras rutas de ambiente el tamaño lo sigue controlando el almacén, archivo por archivo (T1-676).
    plugin: ({ db, almacen, tamanoMaximoDeArchivo, concesion }) =>
      crearPluginDeAmbiente({ db: db(), almacen, tamanoMaximoDeArchivo, concesion }),
  },
  { nombre: "peaje", prefijo: "/peaje", plugin: ({ db }) => crearPluginDePeaje({ db: db() }) },
  {
    nombre: "acceso",
    prefijo: "/acceso",
    plugin: ({ db, concesion }) => crearPluginDeAcceso({ db: db(), concesion }),
  },
  {
    // Pedido de exportación completa (REQ-PLA-011, técnico 9.2.6; ADR 0016, opción A): las reglas y las rutas son del
    // módulo; la API solo lo monta con la base y el almacén de exportaciones. El trabajo lo corre el worker (T1-126).
    nombre: "exportacion",
    prefijo: "/exportacion",
    plugin: ({ db, reloj, almacenDeExportaciones }) =>
      crearPluginDeExportacion({ db: db(), reloj, almacen: almacenDeExportaciones }),
  },
  {
    // Sistema conectado de cada línea con su licencia o contrato (REQ-STC-002; contrato 5.2.1 inc. 7 y 7.7.2). El fin
    // de la concesión da la conservación (contrato 24.3.3). La evaluación del STC en producción no es una ruta: la arma
    // composicion.ts (`componerEvaluacionDelStc`) y la corre arranque.ts al arrancar; con ella, el modo degradado
    // (modoDegradado.ts, ADR 0019) responde 503 en las rutas de operación de una línea que no puede operar, y estas
    // rutas de configuración quedan siempre disponibles para corregirlo.
    nombre: "stc",
    prefijo: "/stc",
    // Con la toma de posesión vigente, la misma fecha civil que usa el modo degradado, un aviso emitido para otra fecha
    // figura resuelto (T1-396; contrato 5.2.1 inc. 7).
    plugin: ({ db, concesion, concesionDeLaRed }) =>
      crearPluginDeStc({ db: db(), concesion, tomaDePosesion: concesionDeLaRed.tomaDePosesion }),
  },
  {
    // Decisión y comunicación del sistema de tráfico de cada línea en la transición (REQ-TRA-002; contrato 5.2.1
    // inc. 7): las constancias van al almacén con bloqueo de objetos y «hoy» sale del reloj del sistema.
    nombre: "trafico",
    prefijo: "/trafico",
    plugin: ({ db, almacen, reloj }) => crearPluginDeTrafico({ db: db(), almacen, reloj }),
  },
  {
    // Avisos para quien opera el sistema (ADR 0024; T1-571). No es un módulo del pliego: las reglas son de
    // `plataforma/operacion` y las rutas, de la API. Se monta igual que uno, con su prefijo y con crm_app.
    nombre: "operacion",
    prefijo: "/operacion",
    plugin: ({ db, reloj }) => crearRutasDeAvisosDeOperacion({ db: db(), reloj }),
  },
];
