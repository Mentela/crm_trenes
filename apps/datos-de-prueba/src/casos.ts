// Los sucesos de la concesión ficticia, como datos: qué se registra y hasta dónde llega cada uno (cargar.ts lo lleva a
// las rutas). Con la misma semilla y la misma referencia, el resultado es idéntico. Las horas se cuentan hacia atrás
// desde la referencia, así quedan relojes corriendo, por vencer y vencidos.
import type { USUARIOS_CON_CARGO, USUARIOS_CON_DATOS_RESERVADOS, USUARIOS_DE_EJEMPLO } from "@crm/identidad/pruebas";
import {
  crearSorteo,
  documento,
  legajo,
  NOMBRES,
  PREFIJO,
  patente,
  type Sorteo,
  telefono,
  texto,
} from "./ficticios.ts";
import { type Linea, UBICACIONES } from "./ubicaciones.ts";

/** Los usuarios del realm de desarrollo. */
export type NombreDeUsuario =
  | keyof typeof USUARIOS_DE_EJEMPLO
  | keyof typeof USUARIOS_CON_CARGO
  | keyof typeof USUARIOS_CON_DATOS_RESERVADOS;

type Clasificacion = {
  clase: "accidente" | "incidente";
  categoria: string;
  subtipo: string | null;
  gravedad: string;
  victimas?: Partial<Victimas>;
  conTerceros?: boolean;
  noConformidad?: string;
  interrumpe?: boolean;
  marcas?: { incendio?: boolean; derrame?: boolean; danoAmbiental?: boolean };
  /** Metros de vía dañada. */
  danosViaM?: number;
  vagones?: number;
  detalle: string;
};
type Victimas = { fatales: number; heridosGraves: number; heridosLeves: number };

export type Persona = {
  rol: "testigo" | "victima";
  nombre: string;
  documento: string;
  domicilio: string;
  contacto: string;
  lesiones?: string;
};
export type Evidencia = { nombre: string; descripcion: string; capturadaEn: string; contenido: string };
export type Documento = {
  tipo: string;
  contenido: Record<string, string>;
  /** Cada firma, del usuario del realm que ocupa ese cargo. */
  firmas?: { usuario: NombreDeUsuario; firmante: string }[];
};
export type Medida = { origen: string; descripcion: string; responsable: string; vence: string };

export type Caso = {
  /** Identifica al suceso en `otrosDatos`. Una segunda carga lo encuentra con ella o con los datos del alta (sucesos.ts). */
  clave: string;
  /** Quien lo registra y lo trabaja. */
  registra: NombreDeUsuario;
  /** El cuerpo de `POST /sucesos`. */
  alta: Record<string, unknown> & {
    linea: Linea;
    ramal: string;
    km: number;
    horaSuceso: string;
    horaConocimiento: string;
    otrosDatos: string;
  };
  informar: boolean;
  inicioTrabajos?: string;
  normalizacion?: {
    normalizadoEn: string;
    boletinDePrecaucion?: string;
  };
  /** Qué se hace si el sistema lo trata como hecho relevante (contrato 24.3.1). Sin esto, su reloj sigue. */
  hechoRelevante?: "comunicar" | { descartar: string };
  comunicarArrollamiento?: boolean;
  personas?: Persona[];
  evidencias?: Evidencia[];
  expediente?: {
    abrir: {
      conOperador: boolean;
      conDanos: boolean;
      pasoANivel: "regular" | "cruce_irregular" | null;
      empresaOperadora?: string;
    };
    documentos: Documento[];
    presentar?: boolean;
  };
  cierreDelCruce?: string;
  investigacion?: { causas: string[]; conclusiones: string; medidas: Medida[] };
  /** Firma la investigación, presenta el expediente y cierra el suceso: siempre otra persona que quien registró. */
  aprueba?: NombreDeUsuario;
};

const HORA = 3_600_000;
const DIA = 24 * HORA;

const FALLA_DE_VIA: Clasificacion = {
  clase: "accidente",
  categoria: "descarrilamiento",
  subtipo: "falla_tecnica",
  gravedad: "accidente_leve",
  interrumpe: true,
  danosViaM: 120,
  vagones: 2,
  detalle: "dos vagones fuera de la vía",
};
const VEHICULO_EN_PASO: Clasificacion = {
  clase: "accidente",
  categoria: "colision",
  subtipo: "paso_nivel",
  gravedad: "accidente_leve",
  victimas: { heridosLeves: 1 },
  conTerceros: true,
  detalle: "vehículo embestido en el paso a nivel",
};
const SEMICOLISION: Clasificacion = {
  clase: "accidente",
  categoria: "semicolision",
  subtipo: "material_movil",
  gravedad: "accidente_leve",
  detalle: "roce entre dos equipos en maniobras",
};
const PERDIDA_DE_MERCADERIA: Clasificacion = {
  clase: "accidente",
  categoria: "otros",
  subtipo: "perdida_mercaderia",
  gravedad: "accidente_leve",
  vagones: 1,
  detalle: "pérdida de granos por una compuerta",
};
const SENAL_TRANSPUESTA: Clasificacion = {
  clase: "incidente",
  categoria: "incidencia",
  subtipo: "transposicion_senal",
  gravedad: "incidente",
  detalle: "señal transpuesta sin consecuencias",
};
const CORTE_POR_CLIMA: Clasificacion = {
  clase: "accidente",
  categoria: "otros",
  subtipo: "corte_via",
  gravedad: "accidente_leve",
  interrumpe: true,
  danosViaM: 30,
  detalle: "terraplén lavado por la lluvia",
};
const FALLA_DE_LOCOMOTORA: Clasificacion = {
  clase: "incidente",
  categoria: "incidencia",
  subtipo: "desperfecto_locomotora",
  gravedad: "incidente",
  interrumpe: true,
  detalle: "locomotora detenida en plena vía",
};

/** Los distintos tipos del técnico 2.1.1.1 y 2.1.1.9, para repartir en las tres líneas. */
const TIPOS: readonly Clasificacion[] = [
  FALLA_DE_VIA,
  VEHICULO_EN_PASO,
  SENAL_TRANSPUESTA,
  {
    clase: "accidente",
    categoria: "incendio_derrame",
    subtipo: "material_rodante",
    gravedad: "accidente_leve",
    marcas: { incendio: true },
    detalle: "principio de incendio en un bogie",
  },
  {
    clase: "accidente",
    categoria: "colision",
    subtipo: "arrollamiento",
    gravedad: "accidente_grave",
    victimas: { fatales: 1 },
    conTerceros: true,
    interrumpe: true,
    detalle: "arrollamiento de una persona",
  },
  FALLA_DE_LOCOMOTORA,
  SEMICOLISION,
  {
    clase: "accidente",
    categoria: "otros",
    subtipo: "vandalismo_hurto",
    gravedad: "accidente_leve",
    conTerceros: true,
    detalle: "hurto de fijaciones de la vía",
  },
  {
    clase: "incidente",
    categoria: "incidencia",
    subtipo: "infraestructura",
    gravedad: "incidente_grave",
    detalle: "riel fisurado detectado en la recorrida",
  },
  CORTE_POR_CLIMA,
  {
    clase: "accidente",
    categoria: "danos_humanos",
    subtipo: null,
    gravedad: "accidente_leve",
    victimas: { heridosLeves: 2 },
    detalle: "caída de dos pasajeros de un operador",
  },
  {
    clase: "incidente",
    categoria: "incidencia",
    subtipo: "transgresion_ro",
    gravedad: "incidente",
    noConformidad: "no_conformidad",
    detalle: "maniobra sin la autorización del reglamento operativo",
  },
  PERDIDA_DE_MERCADERIA,
  {
    clase: "accidente",
    categoria: "descarrilamiento",
    subtipo: "practica_operativa",
    gravedad: "accidente_grave",
    interrumpe: true,
    danosViaM: 350,
    vagones: 6,
    marcas: { derrame: true, danoAmbiental: true },
    detalle: "seis vagones volcados con derrame de carga",
  },
  {
    clase: "accidente",
    categoria: "suicida",
    subtipo: "zona_via",
    gravedad: "accidente_grave",
    victimas: { fatales: 1 },
    conTerceros: true,
    detalle: "persona en la zona de vía",
  },
  {
    clase: "incidente",
    categoria: "incidencia",
    subtipo: "obstruccion_terceros",
    gravedad: "incidente",
    conTerceros: true,
    detalle: "objeto dejado sobre los rieles",
  },
];

const CLIMAS = ["despejado", "lluvia", "niebla", "viento fuerte", "nublado"];

type Lugar = { ramal: string; km: number; entre: readonly [string, string] };

export function generarCasos({ semilla, referencia }: { semilla: string; referencia: Date }): Caso[] {
  const hace = (ms: number) => new Date(referencia.getTime() - ms);
  const iso = (fecha: Date) => fecha.toISOString();
  /** `AAAA-MM-DD`, para los vencimientos de las medidas. */
  const dia = (msDesdeLaReferencia: number) => iso(hace(-msDesdeLaReferencia)).slice(0, 10);
  let correlativo = 0;

  /** El suceso conocido hace `atras` ms, con los once datos completos. */
  function caso(
    clave: string,
    linea: Linea,
    atras: number,
    c: Clasificacion,
    resto: Partial<Omit<Caso, "clave" | "alta">> & { lugar?: Lugar; aviso?: string } = {},
  ): Caso & { sorteo: Sorteo; conocido: Date } {
    const { lugar: fijo, aviso, ...pasos } = resto;
    const sorteo = crearSorteo(`${semilla}:${clave}`);
    const n = ++correlativo;
    const u = sorteo.uno(UBICACIONES[linea]);
    const lugar = fijo ?? {
      ramal: u.ramal,
      km: Math.round(u.desde * 1000 + (u.hasta - u.desde) * sorteo.entero(0, 1000)) / 1000,
      entre: u.entre,
    };
    const conocido = hace(atras);
    const [origen, destino] = sorteo.entero(0, 1) ? lugar.entre : [lugar.entre[1], lugar.entre[0]];
    return {
      clave,
      registra: "concesionario",
      informar: true,
      ...pasos,
      sorteo,
      conocido,
      alta: {
        linea,
        ramal: lugar.ramal,
        km: lugar.km,
        horaSuceso: iso(new Date(conocido.getTime() - sorteo.entero(5, 25) * 60_000)),
        horaConocimiento: iso(conocido),
        clase: c.clase,
        categoria: c.categoria,
        subtipo: c.subtipo,
        gravedad: c.gravedad,
        ...(c.noConformidad ? { noConformidad: c.noConformidad } : {}),
        victimas: { fatales: 0, heridosGraves: 0, heridosLeves: 0, ...c.victimas },
        conTerceros: c.conTerceros ?? false,
        interrumpe: c.interrumpe ?? false,
        afectaViaPrincipal: c.interrumpe ?? false,
        marcas: { incendio: false, derrame: false, danoAmbiental: false, ...c.marcas },
        tren: texto(`tren ${sorteo.entero(2000, 2999)}`),
        locomotora: texto(`locomotora ${sorteo.entero(9000, 9099)}`),
        conductor: { nombre: NOMBRES[n % NOMBRES.length], legajo: legajo(n) },
        jefeTren: { nombre: NOMBRES[(n + 5) % NOMBRES.length], legajo: legajo(n + 500) },
        origen: texto(origen),
        destino: texto(destino),
        magnitud: {
          vagones: Array.from({ length: c.vagones ?? 0 }, (_, i) => ({
            numero: `PRUEBA-V${String(n * 10 + i).padStart(4, "0")}`,
            posicion: 5 + i,
            estado: texto("dañado"),
          })),
          detalle: texto(c.detalle),
        },
        danosViaM: c.danosViaM ?? 0,
        clima: texto(sorteo.uno(CLIMAS)),
        accesoVehicular: sorteo.entero(0, 3) > 0,
        otrosDatos: `${PREFIJO} [${clave}]: ${aviso ?? c.detalle}`,
      },
    };
  }

  /** El trayecto hasta volver a circular: los trabajos empiezan y terminan horas después de conocerlo. */
  function normalizado(c: ReturnType<typeof caso>): ReturnType<typeof caso> {
    const inicio = new Date(c.conocido.getTime() + c.sorteo.entero(1, 3) * HORA);
    const fin = new Date(inicio.getTime() + c.sorteo.entero(2, 30) * HORA);
    return {
      ...c,
      ...(c.alta.interrumpe ? { inicioTrabajos: iso(inicio) } : {}),
      normalizacion: {
        normalizadoEn: iso(fin),
        ...(Number(c.alta.danosViaM) > 0 ? { boletinDePrecaucion: `PRUEBA-BP-${c.sorteo.entero(100, 999)}` } : {}),
      },
    };
  }

  const evidencia = (clave: string, que: string, atras: number): Evidencia => ({
    nombre: `${PREFIJO} ${clave}.pdf`,
    descripcion: texto(que),
    capturadaEn: iso(hace(atras)),
    contenido: que,
  });
  const denuncia = (atras: number): Documento => ({
    tipo: "denuncia",
    contenido: {
      comisaria: texto("comisaría inexistente"),
      fecha: iso(hace(atras)).slice(0, 10),
      numero: `PRUEBA-D${Math.round(atras / DIA)}`,
    },
  });
  const medida = (descripcion: string, vence: number): Medida => ({
    origen: "investigacion",
    descripcion: texto(descripcion),
    responsable: texto("Vía y Obras"),
    vence: dia(vence),
  });

  const casos: ReturnType<typeof caso>[] = [];

  // Un suceso cada once días y medio, de hace 355 días a hace 10, de todos los tipos y en las tres líneas.
  const LINEAS: readonly Linea[] = ["belgrano", "san-martin", "urquiza"];
  for (let i = 0; i < 31; i++) {
    const tipo = TIPOS[i % TIPOS.length] as Clasificacion;
    const c = caso(
      `S${String(i + 1).padStart(2, "0")}`,
      LINEAS[i % 3] as Linea,
      Math.round(355 - i * 11.5) * DIA + ((i * 7) % 20) * HORA,
      tipo,
    );
    if (i % 5 === 4) {
      // Un aviso que nunca se completó: queda registrado, con datos faltantes y su reloj vencido.
      c.informar = false;
      Object.assign(c.alta, { clima: null, danosViaM: null, accesoVehicular: null });
      casos.push(c);
      continue;
    }
    c.hechoRelevante =
      tipo === FALLA_DE_LOCOMOTORA
        ? { descartar: texto("la demora fue breve y no afectó la continuidad del servicio") }
        : "comunicar";
    casos.push(i % 5 === 3 ? c : normalizado(c));
  }

  // Los relojes del hecho relevante (contrato 24.3.1: 24 h desde que se lo conoce).
  casos.push(
    caso("HR-A-TIEMPO", "belgrano", 5 * HORA, VEHICULO_EN_PASO, { hechoRelevante: "comunicar" }),
    normalizado(caso("HR-TARDE", "san-martin", 6 * DIA, CORTE_POR_CLIMA, { hechoRelevante: "comunicar" })),
    caso("HR-CORRIENDO", "urquiza", 4 * HORA, FALLA_DE_VIA),
    caso("HR-POR-VENCER", "san-martin", 20 * HORA, FALLA_DE_VIA),
    caso("HR-VENCIDO", "belgrano", 3 * DIA, CORTE_POR_CLIMA),
    normalizado(
      caso("HR-DESCARTADO", "urquiza", 4 * DIA, FALLA_DE_LOCOMOTORA, {
        hechoRelevante: { descartar: texto("la locomotora se reemplazó y ningún tren se demoró") },
      }),
    ),
  );

  // Un arrollamiento en un paso a nivel, con sus comunicaciones y su expediente en curso.
  casos.push(
    normalizado(
      caso(
        "ARROLLAMIENTO-PAN",
        "belgrano",
        40 * DIA,
        {
          clase: "accidente",
          categoria: "suicida",
          subtipo: "paso_nivel",
          gravedad: "accidente_grave",
          victimas: { fatales: 1 },
          conTerceros: true,
          interrumpe: true,
          detalle: "persona arrollada en un paso a nivel",
        },
        {
          hechoRelevante: "comunicar",
          comunicarArrollamiento: true,
          evidencias: [evidencia("ARROLLAMIENTO-PAN", "relevamiento del paso a nivel", 39 * DIA)],
          expediente: {
            abrir: { conOperador: false, conDanos: false, pasoANivel: "regular" },
            documentos: [
              denuncia(39 * DIA),
              { tipo: "relevamiento", contenido: { descripcion: texto("señalización en buen estado") } },
              { tipo: "informe_tercero", contenido: { descripcion: texto("informe sin la firma del Jefe de UP") } },
            ],
          },
        },
      ),
    ),
  );

  // Un paso a nivel con recurrencia: tres sucesos en 12 meses a menos de 100 m (dominio/recurrencia.ts de sucesos).
  for (const [i, atras] of [300, 170, 30].entries()) {
    casos.push(
      normalizado(
        caso(`PAN-RECURRENTE-${i + 1}`, "urquiza", atras * DIA, VEHICULO_EN_PASO, {
          lugar: { ramal: "uc", km: 251.6 + i * 0.02, entre: ["Paso de los Libres", "Garupá"] },
          hechoRelevante: "comunicar",
          aviso: `vehículo con patente ${patente(i + 1)} embestido en el mismo paso a nivel`,
        }),
      ),
    );
  }

  // Un cruce irregular, con la constancia del escribano y su cierre.
  casos.push(
    normalizado(
      caso("CRUCE-IRREGULAR", "san-martin", 80 * DIA, VEHICULO_EN_PASO, {
        hechoRelevante: "comunicar",
        expediente: {
          abrir: { conOperador: false, conDanos: true, pasoANivel: "cruce_irregular" },
          documentos: [
            denuncia(79 * DIA),
            { tipo: "relevamiento", contenido: { descripcion: texto("cruce sin autorizar") } },
            { tipo: "constancia_escribano", contenido: { escribano: texto("escribana Greta Hipotética") } },
          ],
        },
        cierreDelCruce: iso(hace(70 * DIA)),
      }),
    ),
  );

  // Expedientes con firmas, de usuarios del realm con el cargo que firma. El primero las tiene todas; al segundo le falta
  // la del concesionario, para ver también uno incompleto.
  casos.push(
    normalizado(
      caso("EXPEDIENTE-DESCARRILAMIENTO", "belgrano", 60 * DIA, FALLA_DE_VIA, {
        hechoRelevante: "comunicar",
        evidencias: [
          evidencia("EXPEDIENTE-DESCARRILAMIENTO croquis", "croquis de la zona del descarrilamiento", 59 * DIA),
          evidencia("EXPEDIENTE-DESCARRILAMIENTO vía", "medición de la trocha", 58 * DIA),
        ],
        expediente: {
          abrir: { conOperador: false, conDanos: true, pasoANivel: null },
          documentos: [
            {
              tipo: "informe_descarrilamiento",
              contenido: { descripcion: texto("trocha abierta por durmientes en mal estado") },
              firmas: [
                { usuario: "jefe-via-belgrano", firmante: "jefe_via_y_obras" },
                { usuario: "jefe-transporte-belgrano", firmante: "jefe_transporte" },
                { usuario: "jefe-mecanica-belgrano", firmante: "jefe_mecanica" },
                { usuario: "jefe-up-belgrano", firmante: "jefe_up" },
              ],
            },
            {
              tipo: "planilla_recursos",
              contenido: { recursos: texto("una grúa y una cuadrilla") },
              firmas: [{ usuario: "jefe-up-belgrano", firmante: "jefe_up" }],
            },
          ],
        },
      }),
    ),
    normalizado(
      caso("EXPEDIENTE-OPERADOR", "belgrano", 45 * DIA, SEMICOLISION, {
        expediente: {
          abrir: {
            conOperador: true,
            conDanos: false,
            pasoANivel: null,
            empresaOperadora: "operador-ejemplo",
          },
          documentos: [
            {
              tipo: "acta_conjunta",
              contenido: {
                hecho: texto("roce entre un tren del operador y un equipo de vía"),
                mecanica: texto("maniobra a baja velocidad"),
                causas: texto("aviso tardío"),
              },
              firmas: [{ usuario: "responsable-operador", firmante: "operador" }],
            },
          ],
        },
      }),
    ),
  );

  // Cerrados: expediente presentado e investigación firmada por otra persona. Solo en Belgrano, la única línea con un
  // segundo usuario del concesionario, y con accidentes cuyo expediente no lleva firmas de cargos que faltan.
  for (const [i, [atras, tipo, causa]] of (
    [
      [330, PERDIDA_DE_MERCADERIA, "compuerta mal trabada"],
      [220, SEMICOLISION, "calce de rueda sin colocar"],
      [100, PERDIDA_DE_MERCADERIA, "compuerta con el cierre gastado"],
    ] as const
  ).entries()) {
    const clave = `CERRADO-${i + 1}`;
    casos.push(
      normalizado(
        caso(clave, "belgrano", atras * DIA, tipo, {
          evidencias: [evidencia(clave, `fotografías: ${causa}`, (atras - 1) * DIA)],
          expediente: { abrir: { conOperador: false, conDanos: false, pasoANivel: null }, documentos: [] },
          investigacion: {
            causas: [texto(causa)],
            conclusiones: texto("falla de mantenimiento que se corrige con la medida propuesta"),
            medidas: [medida("revisar el equipo antes de cada salida", i === 2 ? 45 * DIA : (30 - atras) * DIA)],
          },
          aprueba: "jefe-via-belgrano",
        }),
      ),
    );
  }

  casos.push(
    // Una investigación abierta, con una medida vencida.
    normalizado(
      caso("INVESTIGACION-ABIERTA", "san-martin", 25 * DIA, SEMICOLISION, {
        investigacion: {
          causas: [texto("señal poco visible")],
          conclusiones: texto("en análisis"),
          medidas: [medida("despejar la vegetación junto a la señal", -5 * DIA)],
        },
      }),
    ),
    // Con datos reservados (Ley 25.326): una víctima y dos testigos.
    normalizado(
      caso(
        "RESERVADOS",
        "urquiza",
        15 * DIA,
        {
          ...VEHICULO_EN_PASO,
          subtipo: "zona_via",
          victimas: { heridosGraves: 1 },
          detalle: "vehículo embestido en zona de vía",
        },
        {
          hechoRelevante: "comunicar",
          personas: (["victima", "testigo", "testigo"] as const).map((rol, i) => ({
            rol,
            nombre: NOMBRES[i] as string,
            documento: documento(i + 1),
            domicilio: texto("calle Inexistente 0, Ciudad Ficticia"),
            contacto: telefono(i + 1),
            ...(rol === "victima" ? { lesiones: texto("fractura de un brazo") } : {}),
          })),
        },
      ),
    ),
    // De la empresa operadora: lo que ve quien entra como operador.
    caso("OPERADOR-1", "belgrano", 50 * DIA, SENAL_TRANSPUESTA, { registra: "operador" }),
    caso("OPERADOR-2", "urquiza", 12 * DIA, SENAL_TRANSPUESTA, { registra: "operador", informar: false }),
    // Al final, para no cambiarle los datos a los demás. En el ramal que mantiene el subcontratista (red.ts): lo que ve
    // quien entra como `subcontratista`.
    normalizado(
      caso("RAMAL-C3", "belgrano", 35 * DIA, FALLA_DE_VIA, {
        lugar: { ramal: "c3", km: 975.5, entre: ["Empalme C3/S1", "Barranqueras"] },
        hechoRelevante: "comunicar",
      }),
    ),
  );

  // El número del suceso es correlativo por orden de carga: se cargan como pasaron.
  return casos
    .sort((a, b) => a.conocido.getTime() - b.conocido.getTime())
    .map(({ sorteo: _sorteo, conocido: _conocido, ...c }) => c);
}
