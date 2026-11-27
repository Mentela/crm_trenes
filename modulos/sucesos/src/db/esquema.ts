// Tipos de Kysely de las tablas del esquema `sucesos` (db/migraciones/0002-suceso.sql). `numeric` llega de pg como
// texto y `date` se lee con `::text` para no pasar por la zona horaria; los casos de uso los convierten. Ninguna tabla
// admite DELETE (REQ-SUC-016): no hay casos de uso que borren.
import type { ColumnType, Generated } from "kysely";
import type { Categoria, Clase, Gravedad } from "../dominio/catalogos.ts";
import type { Registro } from "../dominio/clasificacion.ts";
import type { TipoDeAviso } from "../dominio/derivacion.ts";
import type { TipoDeReloj } from "../dominio/relojes.ts";

/** Columna que admite null y se puede omitir al insertar. */
type Opcional<T> = ColumnType<T | null, T | null | undefined, T | null>;
type Numero = ColumnType<string, string | number, string | number>;
type Fecha = ColumnType<Date | string, string, string>;
type Instante = ColumnType<Date, Date | string, Date | string>;
type InstanteOpcional = ColumnType<Date | null, Date | string | null | undefined, Date | string | null>;
type Automatico = ColumnType<Date, Date | string | undefined, Date | string>;
type Json<T> = ColumnType<T, string | undefined, string>;

type EstadoDelSuceso = "registrado" | "informado" | "normalizado" | "en_investigacion" | "cerrado";
type RolDePersona = "conductor" | "jefe_tren" | "testigo" | "victima" | "personal";
type TipoDeComunicacion =
  | "hecho_relevante"
  | "arrollamiento"
  | "informe_pasajeros"
  | "informe_conjunto"
  | "fuerza_mayor_notificacion"
  | "fuerza_mayor_informe"
  | "aseguradora";

/** Fecha de conservación (fin de la concesión más 10 años, `dominio/conservacion.ts`): se extiende, nunca se acorta. */
type Conservacion = { conservar_hasta: Fecha };

/** Lo que cuelga de un suceso: se autoriza a través de él y nunca cambia de suceso. */
type DelSuceso = { id: string; suceso_id: string } & Conservacion;

export type TablasDeSucesos = {
  "sucesos.sucesos": Conservacion & {
    id: string;
    numero: string;
    /** Inmutable: la base rechaza el cambio (contrato 7.2.10.2). */
    empresa_id: string;
    linea: string;
    ramal: string;
    km: Numero;
    estado: ColumnType<EstadoDelSuceso, EstadoDelSuceso | undefined, EstadoDelSuceso>;
    clase: Clase;
    categoria: Categoria;
    subtipo: string | null;
    gravedad: Gravedad;
    registro: Registro;
    hora_suceso: Instante;
    hora_conocimiento: Instante;
    con_terceros: boolean;
    victimas_fatales: Generated<number>;
    heridos_graves: Generated<number>;
    heridos_leves: Generated<number>;
    interrumpe: boolean;
    afecta_via_principal: Opcional<boolean>;
    tren: Opcional<string>;
    locomotora: Opcional<string>;
    origen: Opcional<string>;
    destino: Opcional<string>;
    /** `Magnitud` de `dominio/avisoInicial.ts`, como JSON. */
    magnitud: ColumnType<unknown | null, string | null | undefined, string | null>;
    danos_via_m: ColumnType<string | null, string | number | null | undefined, string | number | null>;
    clima: Opcional<string>;
    acceso_vehicular: Opcional<boolean>;
    otros_datos: Opcional<string>;
    /** `NoAplica[]` de `dominio/avisoInicial.ts`, como JSON. */
    no_aplica: Json<{ dato: string; fundamento: string }[]>;
    motivos_de_hecho_relevante: ColumnType<string[], string[] | undefined, string[]>;
    descarte_de_hecho_relevante: Opcional<string>;
    inicio_trabajos: InstanteOpcional;
    normalizado_en: InstanteOpcional;
    version: Generated<number>;
    registrado_por: string;
    registrado_en: Automatico;
    actualizado_en: Automatico;
  };
  /** Reservada (Ley 25.326): solo la lee el caso de uso auditado (T1-86). */
  "sucesos.personas_del_suceso": DelSuceso & {
    rol: RolDePersona;
    nombre: Opcional<string>;
    documento: Opcional<string>;
    legajo: Opcional<string>;
    contacto: Opcional<string>;
    lesiones: Opcional<string>;
    registrado_por: string;
    registrado_en: Automatico;
    actualizado_en: Automatico;
  };
  "sucesos.relojes_del_suceso": DelSuceso & {
    clave: string;
    tipo: TipoDeReloj;
    inicio: Instante;
    vence: Instante;
    cumplido_en: InstanteOpcional;
    descartado_en: InstanteOpcional;
    fundamento_del_descarte: Opcional<string>;
    registrado_en: Automatico;
    actualizado_en: Automatico;
  };
  "sucesos.avisos_del_suceso": DelSuceso & {
    tipo: TipoDeAviso;
    destino: string;
    motivo: string;
    norma: string;
    obligatorio: boolean;
    jurisdiccion: Opcional<string>;
    destinatario: Opcional<string>;
    canal: Opcional<string>;
    enviado_en: InstanteOpcional;
    huella: Opcional<string>;
    registrado_por: string;
    registrado_en: Automatico;
    actualizado_en: Automatico;
  };
  "sucesos.comunicaciones_del_suceso": DelSuceso & {
    tipo: TipoDeComunicacion;
    destinatario: string;
    canal: string;
    asunto: string;
    texto: string;
    /** SHA-256 del texto: la constancia de lo enviado. Ni el texto ni la huella cambian. */
    huella: string;
    enviada_en: InstanteOpcional;
    constancia: Opcional<string>;
    registrado_por: string;
    registrado_en: Automatico;
    actualizado_en: Automatico;
  };
};
