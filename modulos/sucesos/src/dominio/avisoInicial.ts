// Aviso inicial con los once datos mínimos (REQ-SUC-001). SO-PE-001 V.1.1.1, V.3.1 y V.4.1: la conducción avisa
// de inmediato al centro de control con once datos; SO-001 IV.3.1.1: todo accidente o incidente se informa de
// inmediato; técnico 8.3.2. Migrado de la demo (DATOS_AVISO de domain/catalogos.ts).
import { ErrorDeDominio } from "@crm/nucleo";

export type Vagon = { numero: string; posicion: number | null; estado: string };

/** Dato 7: vagones afectados y su posición, o un detalle si no hay vagones (locomotora sola, corte de vía). */
export type Magnitud = { vagones: readonly Vagon[]; detalle: string };

export type DatosDelAviso = {
  /** ISO 8601 con zona horaria. */
  horaSuceso?: string | null;
  /** ISO 8601 con zona horaria: cuándo lo supo el centro de control. */
  horaConocimiento?: string | null;
  tren?: string | null;
  locomotora?: string | null;
  conductor?: string | null;
  jefeTren?: string | null;
  origen?: string | null;
  destino?: string | null;
  /** La división sale del ramal (red ferroviaria): el aviso guarda ramal y km, nunca solo texto de ubicación. */
  ramal?: string | null;
  km?: number | null;
  afectaViaPrincipal?: boolean | null;
  magnitud?: Magnitud | null;
  /** Metros de vía dañada (dato 8); cero es un dato. */
  danosViaM?: number | null;
  clima?: string | null;
  accesoVehicular?: boolean | null;
  otrosDatos?: string | null;
};

export type DatoMinimoId =
  | "fecha_hora"
  | "tren"
  | "conductor"
  | "origen_destino"
  | "lugar"
  | "via_principal"
  | "magnitud"
  | "danos_via"
  | "clima"
  | "acceso_vehicular"
  | "otros_datos";

export type DatoMinimo = {
  n: number;
  id: DatoMinimoId;
  nombre: string;
  /** Se puede marcar «no aplica» con fundamento; la fecha y hora y el lugar se informan siempre. */
  admiteNoAplica: boolean;
  completo: (d: DatosDelAviso) => boolean;
};

const texto = (v: string | null | undefined) => typeof v === "string" && v.trim() !== "";
const definido = (v: boolean | null | undefined) => typeof v === "boolean";
const ISO_CON_ZONA = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(:\d{2}(\.\d{1,9})?)?(Z|[+-]\d{2}:\d{2})$/;
/** ISO 8601 con zona y una fecha que existe: el 30 de febrero no se corre al 2 de marzo. */
function horaValida(v: string | null | undefined): boolean {
  const m = typeof v === "string" ? v.match(ISO_CON_ZONA) : null;
  if (!m || !Number.isFinite(Date.parse(v as string))) return false;
  const [anio, mes, dia, hora, minuto] = m.slice(1, 6).map(Number) as [number, number, number, number, number];
  const fecha = new Date(Date.UTC(anio, mes - 1, dia));
  return fecha.getUTCMonth() === mes - 1 && fecha.getUTCDate() === dia && hora < 24 && minuto < 60;
}
const kmValido = (v: number | null | undefined) => typeof v === "number" && Number.isFinite(v) && v >= 0;

/** SO-PE-001 V.1.1.1: los once datos mínimos del aviso de la conducción al centro de control, en su orden. */
export const DATOS_MINIMOS: readonly DatoMinimo[] = [
  { n: 1, id: "fecha_hora", nombre: "Fecha y hora", admiteNoAplica: false, completo: (d) => horaValida(d.horaSuceso) },
  {
    n: 2,
    id: "tren",
    nombre: "Tren y locomotora",
    admiteNoAplica: true,
    completo: (d) => texto(d.tren) && texto(d.locomotora),
  },
  {
    n: 3,
    id: "conductor",
    nombre: "Conductor y jefe de tren",
    admiteNoAplica: true,
    completo: (d) => texto(d.conductor) && texto(d.jefeTren),
  },
  {
    n: 4,
    id: "origen_destino",
    nombre: "Origen y destino",
    admiteNoAplica: true,
    completo: (d) => texto(d.origen) && texto(d.destino),
  },
  {
    n: 5,
    id: "lugar",
    nombre: "Lugar: ramal y kilómetro",
    admiteNoAplica: false,
    completo: (d) => texto(d.ramal) && kmValido(d.km),
  },
  {
    n: 6,
    id: "via_principal",
    nombre: "Si afecta la vía principal",
    admiteNoAplica: true,
    completo: (d) => definido(d.afectaViaPrincipal),
  },
  {
    n: 7,
    id: "magnitud",
    nombre: "Magnitud: vagones afectados y posición",
    admiteNoAplica: true,
    completo: (d) => !!d.magnitud && (d.magnitud.vagones.length > 0 || texto(d.magnitud.detalle)),
  },
  {
    n: 8,
    id: "danos_via",
    nombre: "Daños en la vía y longitud",
    admiteNoAplica: true,
    completo: (d) => typeof d.danosViaM === "number" && Number.isFinite(d.danosViaM) && d.danosViaM >= 0,
  },
  { n: 9, id: "clima", nombre: "Estado del tiempo", admiteNoAplica: true, completo: (d) => texto(d.clima) },
  {
    n: 10,
    id: "acceso_vehicular",
    nombre: "Acceso vehicular",
    admiteNoAplica: true,
    completo: (d) => definido(d.accesoVehicular),
  },
  {
    n: 11,
    id: "otros_datos",
    nombre: "Otra información útil",
    admiteNoAplica: true,
    completo: (d) => texto(d.otrosDatos),
  },
];

/** «No aplica» con su fundamento: lo que permite informar el suceso sin ese dato (REQ-SUC-001). */
export type NoAplica = { dato: DatoMinimoId; fundamento: string };

export type DatoFaltante = { n: number; id: DatoMinimoId; nombre: string };

/**
 * El alta rechaza un suceso sin hora del suceso, hora de conocimiento, ramal o km (REQ-SUC-001): sin ellos no hay
 * relojes (SO-PE-001 V.1.1.1; contrato 24.3.1) ni ubicación por ramal y km. Lanza un 422 con los campos que faltan.
 */
export function validarAltaDelAviso(datos: DatosDelAviso): void {
  const errores: { campo: string; mensaje: string }[] = [];
  if (!horaValida(datos.horaSuceso)) {
    errores.push({ campo: "horaSuceso", mensaje: "Falta la hora del suceso (ISO 8601 con zona horaria)" });
  }
  if (!horaValida(datos.horaConocimiento)) {
    errores.push({ campo: "horaConocimiento", mensaje: "Falta la hora de conocimiento (ISO 8601 con zona horaria)" });
  } else if (
    horaValida(datos.horaSuceso) &&
    Date.parse(datos.horaConocimiento as string) < Date.parse(datos.horaSuceso as string)
  ) {
    // Técnico 8.3.1: los relojes corren desde el conocimiento, que nunca es anterior al suceso (REQ-SUC-004).
    errores.push({
      campo: "horaConocimiento",
      mensaje: "La hora de conocimiento no puede ser anterior a la del suceso",
    });
  }
  if (!texto(datos.ramal)) errores.push({ campo: "ramal", mensaje: "Falta el ramal" });
  if (!kmValido(datos.km)) errores.push({ campo: "km", mensaje: "Falta el km (un número desde cero)" });
  if (errores.length) {
    throw new ErrorDeDominio({
      codigo: "aviso-incompleto",
      titulo: "Al aviso le faltan datos obligatorios",
      detalle: "Un suceso se registra con la hora del suceso, la hora de conocimiento, el ramal y el km",
      errores,
    });
  }
}

/** Valida las marcas «no aplica»: con fundamento, una por dato y nunca para la fecha y hora ni el lugar. */
export function validarNoAplica(noAplica: readonly NoAplica[]): void {
  const errores: { campo: string; mensaje: string }[] = [];
  const vistos = new Set<DatoMinimoId>();
  noAplica.forEach((marca, i) => {
    const dato = DATOS_MINIMOS.find((d) => d.id === marca.dato);
    if (!dato) {
      errores.push({ campo: `noAplica.${i}.dato`, mensaje: `"${marca.dato}" no es uno de los once datos mínimos` });
    } else if (!dato.admiteNoAplica) {
      errores.push({ campo: `noAplica.${i}.dato`, mensaje: `«${dato.nombre}» se informa siempre` });
    } else if (vistos.has(dato.id)) {
      errores.push({ campo: `noAplica.${i}.dato`, mensaje: `«${dato.nombre}» está marcado dos veces` });
    }
    if (dato) vistos.add(dato.id);
    if (!texto(marca.fundamento)) {
      errores.push({ campo: `noAplica.${i}.fundamento`, mensaje: "«No aplica» lleva su fundamento" });
    }
  });
  if (errores.length) {
    throw new ErrorDeDominio({ codigo: "no-aplica-invalido", titulo: "Marca «no aplica» inválida", errores });
  }
}

/** Cada uno de los once datos con su estado, en orden (como la lista de la demo). */
export function datosDelAviso(
  datos: DatosDelAviso,
): { n: number; id: DatoMinimoId; nombre: string; completo: boolean }[] {
  return DATOS_MINIMOS.map((d) => ({ n: d.n, id: d.id, nombre: d.nombre, completo: d.completo(datos) }));
}

/**
 * Los datos de los once que faltan y no tienen una marca «no aplica» válida (con fundamento y para un dato que la
 * admite). Es la lista que queda guardada en el suceso.
 */
export function datosFaltantes(datos: DatosDelAviso, noAplica: readonly NoAplica[] = []): DatoFaltante[] {
  const justificados = new Set(
    noAplica
      .filter((m) => texto(m.fundamento) && DATOS_MINIMOS.some((d) => d.id === m.dato && d.admiteNoAplica))
      .map((m) => m.dato),
  );
  return DATOS_MINIMOS.filter((d) => !d.completo(datos) && !justificados.has(d.id)).map((d) => ({
    n: d.n,
    id: d.id,
    nombre: d.nombre,
  }));
}

/** El suceso pasa a «informado» solo sin datos faltantes (REQ-SUC-001). */
export function estadoParaInformar(
  datos: DatosDelAviso,
  noAplica: readonly NoAplica[] = [],
): { puede: boolean; faltantes: DatoFaltante[] } {
  const faltantes = datosFaltantes(datos, noAplica);
  return { puede: faltantes.length === 0, faltantes };
}
