import { createHash } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import type { Page, Route } from "@playwright/test";
import { TITULO_DEL_400, validarAlta, validarLectura, validarVerificacion } from "./esquema-del-aviso-de-prueba.ts";
import { type PersonaDelAviso, revisarAlta } from "./once-datos-de-prueba.ts";

// API de sucesos de prueba para los e2e: atiende `/api/sucesos*` dentro del navegador de Playwright (page.route), como
// las de red, bienes y ambiente. En los e2e no corre la API (los tokens no tienen firma válida): las rutas se prueban
// contra la base en `modulos/sucesos/src/http/`. Lo que importa acá es el lado de la web: que las pantallas montadas
// manden lo que corresponde con el token y muestren lo que responde. Guarda estado: un suceso registrado se puede
// informar, aparece en el tablero y en el parte, y lo que le pasa después (el inicio de los trabajos, la normalización,
// los documentos y las evidencias del expediente) lo carga el test con los métodos de la clase, como lo harían otras
// pantallas o la app de campo, que la web todavía no monta.
//
// Como la API real (T1-22): el alta exige la hora del suceso y la de conocimiento (ISO 8601 con zona y una fecha que
// existe), el ramal y el km desde cero (422 con cada campo), rechaza las marcas «no aplica» inválidas, rechaza con 403
// al rol de solo lectura y devuelve el suceso con los datos de los once que faltan para informarlo (SO-PE-001
// V.1.1.1). Antes, el cuerpo pasa por el mismo esquema JSON que la ruta real y con las mismas opciones de Ajv que Fastify
// (`esquema-del-aviso-de-prueba.ts`, T1-185): 400 con lo que la real rechaza y la misma coerción de tipos. La regla de
// los once datos está en `once-datos-de-prueba.ts`, comparada con la del módulo (T1-132); el paso a
// «informado» responde 422 si falta alguno sin su «no aplica». Las respuestas tienen la forma de los esquemas de
// `modulos/sucesos/src/http/` (solo lo que usan las pantallas), con datos sintéticos. Los plazos de los relojes son los
// del dominio (`dominio/relojes.ts`), fijos para el escenario del e2e: no se cuentan feriados ni días hábiles acá.

/** Lo que manda la pantalla del aviso nuevo (`cuerpoDelAviso` del módulo), con lo que la API de prueba mira. */
export type AltaDeSuceso = {
  linea: string;
  ramal: string | null;
  km: number | null;
  horaSuceso: string | null;
  horaConocimiento: string | null;
  clase: string;
  categoria: string | null;
  gravedad: string;
  interrumpe: boolean;
  afectaViaPrincipal: boolean | null;
  tren: string | null;
  locomotora: string | null;
  conductor: PersonaDelAviso;
  jefeTren: PersonaDelAviso;
  origen: string | null;
  destino: string | null;
  magnitud: { vagones: unknown[]; detalle: string } | null;
  danosViaM: number | null;
  clima: string | null;
  accesoVehicular: boolean | null;
  otrosDatos: string | null;
  noAplica: { dato: string; fundamento: string }[];
  // Lo que la API de prueba guarda sin mostrarlo: solo cuenta para reconocer un alta igual (`contenidoGuardado`).
  subtipo?: string | null;
  noConformidad?: string | null;
  conTerceros?: boolean;
  victimas?: { fatales: number; heridosGraves: number; heridosLeves: number };
  marcas?: { incendio: boolean; derrame: boolean; danoAmbiental: boolean };
};

/**
 * Cómo falla sin respuesta la próxima alta (`fallarLaProximaAlta`): un 503 después de guardarla (llegó y se perdió la
 * respuesta) o sin guardarla.
 */
export type FallaDelAlta = "guardada" | "sin-guardar";

export type SucesoFalso = {
  id: string;
  numero: string;
  linea: string;
  ramal: string;
  km: number;
  estado: "registrado" | "informado" | "normalizado";
  version: number;
  fueraDeLaConcesion: boolean;
  datosFaltantes: string[];
};

/** Un documento del expediente cargado por el test (`documentar`), con su versión vigente y sus firmas. */
export type DocumentoFalso = {
  id: string;
  tipo: string;
  nombre: string;
  formulario: string;
  contenido: Record<string, string>;
  firmas: string[];
  registradoEn: string;
};

/** Una evidencia preservada cargada por el test (`documentar`): la huella es la SHA-256 de su contenido. */
export type EvidenciaFalsa = {
  id: string;
  nombreDeArchivo: string;
  descripcion: string;
  tipo: string;
  contenido: string;
  capturadaEn: string;
};

/**
 * Lo que devuelve la lectura auditada de los datos reservados (`POST /sucesos/:id/datos-reservados/lecturas`, T1-87;
 * esquema `datosReservados` de `modulos/sucesos/src/http/esquemasDeDatosReservados.ts`): testigos, víctimas y lesiones,
 * la denuncia y el informe /03 con sus versiones, y los pedidos de informe con su descargo. Lo carga el test
 * (`reservar`) con datos sintéticos: nunca nombres ni documentos de personas reales (Ley 25.326).
 */
export type DatosReservadosFalsos = {
  personas: {
    id: string;
    rol: "testigo" | "victima" | "conductor_vehiculo" | "socorrista" | "personal" | "conductor" | "jefe_tren";
    nombre: string | null;
    documento: string | null;
    legajo: string | null;
    domicilio: string | null;
    contacto: string | null;
    lesiones: string | null;
    registradaEn: string;
  }[];
  documentos: {
    id: string;
    tipo: "informe_tercero" | "denuncia";
    nombre: string;
    formulario: string;
    versiones: { numero: number; contenido: Record<string, unknown>; motivo: string | null; registradaEn: string }[];
  }[];
  pedidosDeInforme: {
    id: string;
    notificadoEn: string;
    agente: { nombre: string | null; legajo: string | null };
    contenido: Record<string, unknown>;
    descargo: { id: string; firmadoEn: string; recibidoEn: string; contenido: Record<string, unknown> } | null;
  }[];
};

/** Una lectura de los datos reservados que la API de prueba aceptó: lo que la real deja en la auditoría. */
export type LecturaReservadaFalsa = { sucesoId: string; motivo: string };

/** El mismo tope del motivo que la API real (`MOTIVO_MAXIMO` de `dominio/datosReservados.ts`). */
const MOTIVO_MAXIMO = 500;

/**
 * La investigación del suceso, aparte de su estado (`INVESTIGACIONES` de `dominio/situacionDeInvestigacion.ts`, T1-384):
 * `apps/web` no puede importar el dominio del módulo, así que se repite acá, como los demás catálogos.
 */
const INVESTIGACIONES = ["sin_abrir", "en_curso", "concluida"] as const;
type Investigacion = (typeof INVESTIGACIONES)[number];

type Normalizacion = { en: string; boletinDePrecaucion: string | null; fundamentoSinPrecaucion: string | null };

type Estado = SucesoFalso & {
  alta: AltaDeSuceso;
  /** Cuándo se registró, con la hora del servidor (`ahora`). */
  registradoEn: number;
  /** Si la registró la persona de la sesión (`POST /sucesos`); lo que carga el test (`cargarSuceso`) es de otra. */
  propia: boolean;
  /** La hora del suceso y la de conocimiento, en ISO UTC (como las devuelve la API). */
  horaSuceso: string;
  horaConocimiento: string;
  inicioTrabajos: string | null;
  normalizacion: Normalizacion | null;
  documentos: DocumentoFalso[];
  evidencias: EvidenciaFalsa[];
  /** El informe de investigación interna, si se abrió, y cuándo se firmó (contrato 7.6.4.2 y 7.6.4.3). */
  informe: { firmadoEn: string | null } | null;
  reservados: DatosReservadosFalsos;
};

const HORA_MS = 60 * 60 * 1000;
const MINUTO_MS = 60 * 1000;
const enIso = (ms: number) => new Date(ms).toISOString();
const huellaDe = (texto: string) => createHash("sha256").update(texto).digest("hex");

/** Lo que suma la API real al transcurrido de la verificación (`MARGEN_DE_LA_VERIFICACION_MS` de la aplicación). */
const MARGEN_DE_LA_VERIFICACION_MS = 2 * MINUTO_MS;

const textoONulo = (v: string | null | undefined) => v?.trim() || null;
const redondeado = (v: number | null | undefined, decimales: number) =>
  typeof v === "number" ? Number(v.toFixed(decimales)) : null;
const personaGuardada = (p: PersonaDelAviso | undefined) => ({
  nombre: textoONulo(p?.nombre),
  legajo: textoONulo(p?.legajo),
});

/**
 * El contenido del alta como lo guarda la API real (`normalizar` y las columnas de `sucesos.sucesos`): los textos sin
 * espacios de los bordes, el km a la milésima, los metros de vía al decímetro, las horas como instantes y los valores
 * por omisión. Es lo que compara la verificación del alta propia (`buscarAltaPropia`).
 */
const contenidoGuardado = (a: AltaDeSuceso) => ({
  linea: a.linea,
  ramal: a.ramal,
  km: redondeado(a.km, 3),
  horaSuceso: Date.parse(a.horaSuceso ?? ""),
  horaConocimiento: Date.parse(a.horaConocimiento ?? ""),
  clase: a.clase,
  categoria: a.categoria ?? null,
  subtipo: textoONulo(a.subtipo),
  gravedad: a.gravedad,
  victimas: a.victimas ?? { fatales: 0, heridosGraves: 0, heridosLeves: 0 },
  conTerceros: a.conTerceros ?? false,
  noConformidad: a.noConformidad ?? null,
  interrumpe: a.interrumpe,
  afectaViaPrincipal: a.afectaViaPrincipal ?? null,
  marcas: a.marcas ?? { incendio: false, derrame: false, danoAmbiental: false },
  tren: textoONulo(a.tren),
  locomotora: textoONulo(a.locomotora),
  conductor: personaGuardada(a.conductor),
  jefeTren: personaGuardada(a.jefeTren),
  origen: textoONulo(a.origen),
  destino: textoONulo(a.destino),
  magnitud: a.magnitud ?? null,
  danosViaM: redondeado(a.danosViaM, 1),
  clima: textoONulo(a.clima),
  accesoVehicular: a.accesoVehicular ?? null,
  otrosDatos: textoONulo(a.otrosDatos),
  noAplica: (a.noAplica ?? []).map((m) => ({ dato: m.dato, fundamento: m.fundamento.trim() })),
});

/** Los roles de realm del token (sin verificar la firma: eso lo hace la API real). */
function rolesDe(autorizacion: string | null): string[] {
  const carga = autorizacion?.replace(/^Bearer /, "").split(".")[1];
  if (!carga) return [];
  const claims = JSON.parse(Buffer.from(carga, "base64url").toString("utf8")) as {
    realm_access?: { roles?: string[] };
  };
  return claims.realm_access?.roles ?? [];
}

export type Pedido = { metodo: string; ruta: string; autorizacion: string | null; cuerpo: unknown };

/** El día `AAAA-MM-DD` de un instante en la hora oficial (UTC−3 todo el año). */
const diaOficial = (ms: number) => new Date(ms - 3 * HORA_MS).toISOString().slice(0, 10);
const finDelDia = (dia: string) => Date.parse(`${dia}T23:59:59.999-03:00`);

/** El fin del quinto día hábil siguiente (sin feriados: alcanza para el escenario del e2e). */
function finDeCincoDiasHabiles(desde: number): number {
  let dia = diaOficial(desde);
  for (let habiles = 0; habiles < 5; ) {
    dia = new Date(Date.parse(`${dia}T12:00:00Z`) + 24 * HORA_MS).toISOString().slice(0, 10);
    const semana = new Date(`${dia}T12:00:00Z`).getUTCDay();
    if (semana !== 0 && semana !== 6) habiles++;
  }
  return Date.parse(`${dia}T23:59:59.000-03:00`);
}

/**
 * La investigación deducida de lo guardado, con la regla de `investigacionDelSuceso` del módulo (contrato 7.6.4.1 a
 * 7.6.4.3; técnico 8.3.6): en curso desde que se abre el informe interno; concluida con él firmado y el expediente
 * abierto, porque sin expediente no consta si hubo un operador. Acá ninguno lo tiene (`conOperador: false`), así que el
 * informe conjunto no entra.
 */
function investigacionDe(s: Estado): Investigacion {
  if (!s.informe) return "sin_abrir";
  return s.informe.firmadoEn && s.documentos.length > 0 ? "concluida" : "en_curso";
}

type Reloj = {
  clave: string;
  tipo: string;
  nombre: string;
  inicio: string;
  vence: string;
  avisoDesde: string;
  cumplidoEn: string | null;
};

/** Los relojes del suceso (`dominio/relojes.ts`), con el hito que cumple cada uno. */
function relojesDe(s: Estado): Reloj[] {
  const inicio = Date.parse(s.horaSuceso);
  const ultimoCuarto = (vence: number) => enIso(inicio + 0.75 * (vence - inicio));
  const relojes: Reloj[] = [];
  if (s.alta.interrumpe) {
    // Técnico 8.3.1: iniciar la restitución en 24 h, con aviso 6 h antes. Contrato 7.6.4.1: restablecer en 24 h.
    const vence = inicio + 24 * HORA_MS;
    relojes.push({
      clave: "restitucion",
      tipo: "restitucion",
      nombre: "Iniciar la restitución",
      inicio: s.horaSuceso,
      vence: enIso(vence),
      avisoDesde: enIso(vence - 6 * HORA_MS),
      cumplidoEn: s.inicioTrabajos,
    });
    relojes.push({
      clave: "restablecimiento",
      tipo: "restablecimiento",
      nombre: "Restablecer la circulación",
      inicio: s.horaSuceso,
      vence: enIso(vence),
      avisoDesde: ultimoCuarto(vence),
      cumplidoEn: s.normalizacion?.en ?? null,
    });
  }
  // Técnico 8.3.2 y 8.3.3: el expediente completo dentro de los 5 días hábiles de ocurrido.
  const venceExpediente = finDeCincoDiasHabiles(inicio);
  relojes.push({
    clave: "expediente",
    tipo: "expediente",
    nombre: "Presentar el expediente",
    inicio: s.horaSuceso,
    vence: enIso(venceExpediente),
    avisoDesde: ultimoCuarto(venceExpediente),
    cumplidoEn: null,
  });
  return relojes;
}

/** El estado de un reloj a una hora, con la regla de `evaluarReloj` de @crm/plazos. */
function estadoDelReloj(r: Reloj, ahora: number) {
  const vence = Date.parse(r.vence);
  if (r.cumplidoEn) return Date.parse(r.cumplidoEn) <= vence ? "cumplido" : "cumplido_tarde";
  if (ahora > vence) return "vencido";
  return ahora >= Date.parse(r.avisoDesde) ? "por_vencer" : "en_curso";
}

const NOMBRES_DE_CLASE: Record<string, string> = { accidente: "Accidente", incidente: "Incidente" };
const NOMBRES_DE_GRAVEDAD: Record<string, string> = {
  accidente_grave: "Accidente grave",
  accidente_leve: "Accidente leve",
  incidente: "Incidente",
};

/** Lo que exige el expediente de un descarrilamiento (SO-PE-001 V.1.6 a V.1.10), como lo devuelve T1-24. */
const INFORME_SECTORIAL = {
  tipo: "informe_descarrilamiento",
  nombre: "Informe sectorial de descarrilamiento",
  formulario: "SO-PE-001/02",
  norma: "SO-PE-001 V.1.6 a V.1.10",
  motivo: "Descarrilamiento",
  firmas: ["jefe_via_y_obras", "jefe_transporte", "jefe_mecanica", "jefe_up"],
};

export class ApiDeSucesosFalsa {
  /** Cada pedido que llegó, para comprobar lo que manda la pantalla y el token que adjunta. */
  readonly pedidos: Pedido[] = [];
  readonly sucesos = new Map<string, Estado>();
  /**
   * La hora del servidor: la del tablero, el corte del parte y la verificación. El test la fija igual que el reloj del
   * navegador (`page.clock.setFixedTime`) para que lo que calcula la API y lo que muestra la pantalla coincidan.
   */
  ahora: () => number = () => Date.now();

  constructor(
    private readonly page: Page,
    /** El access token de la sesión: la API de prueba rechaza con 401 lo que llegue sin él, como la real. */
    private readonly token: string,
  ) {}

  async instalar(): Promise<this> {
    await this.page.route(/\/api\/sucesos(\/|$|\?)/, (route) => this.atender(route));
    return this;
  }

  /** Las lecturas de los datos reservados que se aceptaron, con su motivo (lo que la real audita). */
  readonly lecturas: LecturaReservadaFalsa[] = [];

  /**
   * Los pedidos que cambian datos (las altas y los pasos a informado); verificar las huellas o un alta propia y leer
   * los datos reservados no cambian nada.
   */
  get escrituras() {
    return this.pedidos.filter(
      (p) =>
        p.metodo === "POST" &&
        !p.ruta.endsWith("/expediente/verificacion") &&
        p.ruta !== "/sucesos/altas-propias/verificacion" &&
        !p.ruta.endsWith("/datos-reservados/lecturas"),
    );
  }

  private falla: FallaDelAlta | null = null;

  /**
   * La próxima alta (`POST /sucesos`) responde 503, como cuando se cae la API o la red en el medio: guardada (llegó,
   * pero la respuesta se perdió) o sin guardar (T1-327). Vale para una sola; la siguiente responde como siempre.
   */
  fallarLaProximaAlta(falla: FallaDelAlta) {
    this.falla = falla;
  }

  // --- Lo que carga el test (otras pantallas o la app de campo, que la web todavía no monta) ---------------------

  private suceso(id: string): Estado {
    const s = this.sucesos.get(id);
    if (!s) throw new Error(`La API de sucesos de prueba no tiene el suceso ${id}`);
    return s;
  }

  /**
   * Como `POST /sucesos/:id/inicio-de-trabajos` (T1-28; técnico 8.3.1): cumple el reloj de la restitución. Con las
   * mismas condiciones que `registrarInicioDeTrabajos`: solo si interrumpe, una vez y antes de normalizar.
   */
  iniciarTrabajos(id: string, en: string) {
    const s = this.suceso(id);
    if (!s.alta.interrumpe) throw new Error("El suceso no interrumpe la circulación");
    if (s.inicioTrabajos) throw new Error("El inicio de los trabajos ya está registrado");
    if (s.normalizacion) throw new Error("El suceso ya está normalizado");
    s.inicioTrabajos = new Date(en).toISOString();
    s.version += 1;
  }

  /**
   * Como `POST /sucesos/:id/normalizacion` (T1-28; contrato 7.6.4.1): cumple el restablecimiento y cierra el corte. Como
   * `normalizarSuceso`, solo normaliza un suceso informado, y con daños en la vía exige la precaución de velocidad
   * (anexo IV 5.2).
   */
  normalizar(id: string, en: string, boletinDePrecaucion: string | null) {
    const s = this.suceso(id);
    if (s.estado !== "informado") throw new Error("Solo se normaliza un suceso informado");
    if (this.conDanosEnLaVia(s) && !boletinDePrecaucion) {
      throw new Error("Un suceso con daños en la vía no se normaliza sin resolver la precaución de velocidad");
    }
    s.normalizacion = {
      en: new Date(en).toISOString(),
      boletinDePrecaucion,
      fundamentoSinPrecaucion: boletinDePrecaucion ? null : "Sin daños en la vía",
    };
    s.estado = "normalizado";
    s.version += 1;
  }

  private conDanosEnLaVia(s: Estado) {
    return s.alta.danosViaM !== null && s.alta.danosViaM > 0;
  }

  /**
   * Un suceso dado de alta por otra vía (la app de campo, otra sesión): pasa por el mismo esquema y la misma regla de
   * los once que `POST /sucesos`, y falla si la real lo rechazaría.
   */
  async cargarSuceso(cuerpo: AltaDeSuceso): Promise<SucesoFalso> {
    const validado = await validarAlta(cuerpo);
    if ("errores" in validado) throw new Error(`La API real rechazaría el alta: ${JSON.stringify(validado.errores)}`);
    const alta = validado.cuerpo as AltaDeSuceso;
    const revision = revisarAlta(alta);
    if (revision.estado !== 201) throw new Error(`La API real rechazaría el alta: ${revision.titulo}`);
    return this.registrado(this.crear(alta, revision.datosFaltantes, false));
  }

  /**
   * Los datos reservados del suceso (REQ-SUC-024; Ley 25.326), como los cargan el aviso, el formulario /03 y los
   * pedidos de informe (T1-25 y T1-29): el detalle los cuenta y la lectura auditada los devuelve.
   */
  reservar(id: string, datos: DatosReservadosFalsos) {
    this.suceso(id).reservados = datos;
  }

  /** Abre el expediente con un documento y una evidencia (T1-24 y T1-30; SO-PE-001 V.1.6 a V.1.11). */
  documentar(id: string, documento: DocumentoFalso, evidencia: EvidenciaFalsa) {
    const s = this.suceso(id);
    s.documentos.push(documento);
    s.evidencias.push(evidencia);
  }

  /** Abre el informe de investigación interna (contrato 7.6.4.1 y 7.6.4.2): puede ser antes de normalizar. */
  abrirInvestigacion(id: string) {
    const s = this.suceso(id);
    if (s.informe) throw new Error("El informe de investigación ya está abierto");
    s.informe = { firmadoEn: null };
  }

  /** Firma el informe de investigación interna a la hora del servidor (contrato 7.6.4.3; técnico 8.3.4). */
  firmarInvestigacion(id: string) {
    const s = this.suceso(id);
    if (!s.informe) throw new Error("No hay informe de investigación que firmar");
    if (s.informe.firmadoEn) throw new Error("El informe de investigación ya está firmado");
    s.informe.firmadoEn = enIso(this.ahora());
  }

  // --- Las rutas ------------------------------------------------------------------------------------------------

  private async atender(route: Route) {
    const pedido = route.request();
    const url = new URL(pedido.url());
    const ruta = url.pathname.replace(/^\/api/, "");
    const autorizacion = pedido.headers().authorization ?? null;
    const metodo = pedido.method();
    const cuerpo = metodo === "POST" ? (pedido.postDataJSON() ?? null) : null;
    this.pedidos.push({ metodo, ruta, autorizacion, cuerpo });
    if (autorizacion !== `Bearer ${this.token}`) return problema(route, 401, "No autenticado");
    // REQ-SUC-024: leer los datos reservados es POST (deja la auditoría con el motivo), pero no escribe.
    const lectura = ruta.match(/^\/sucesos\/([^/]+)\/datos-reservados\/lecturas$/);
    if (metodo === "POST" && lectura) {
      return this.leerReservados(route, decodeURIComponent(lectura[1] ?? ""), autorizacion, cuerpo);
    }
    // REQ-SUC-010: verificar las huellas no cambia nada, así que la CNRT también puede pedirlo.
    const verificacion = ruta.match(/^\/sucesos\/([^/]+)\/expediente\/verificacion$/);
    if (metodo === "POST" && verificacion) return this.verificar(route, decodeURIComponent(verificacion[1] ?? ""));
    // Técnico 10.2: la CNRT controla, no carga. Ningún rol de solo lectura escribe.
    if (metodo === "POST" && rolesDe(autorizacion).includes("cnrt")) {
      return problema(route, 403, "Acción no permitida");
    }

    if (metodo === "POST" && ruta === "/sucesos") return this.registrar(route, cuerpo);
    if (metodo === "POST" && ruta === "/sucesos/altas-propias/verificacion") {
      return this.verificarAltaPropia(route, cuerpo);
    }
    const informar = ruta.match(/^\/sucesos\/([^/]+)\/informar$/);
    if (metodo === "POST" && informar) return this.informar(route, decodeURIComponent(informar[1] ?? ""));
    if (metodo !== "GET") return problema(route, 404, "No existe en la API de sucesos de prueba");

    const consulta = url.searchParams;
    if (ruta === "/sucesos/tablero") {
      // Como `filtroDeInvestigacion` del módulo: un valor que no es del catálogo (tampoco el vacío) es un 400.
      const filtro = consulta.get("investigacion");
      if (filtro !== null && !INVESTIGACIONES.some((i) => i === filtro)) {
        const errores = [{ campo: "/investigacion", mensaje: "must be equal to one of the allowed values" }];
        return problema(route, 400, TITULO_DEL_400, { codigo: "validacion", errores });
      }
      return route.fulfill({ json: this.tablero(consulta) });
    }
    if (ruta === "/sucesos/escenarios-de-peaje") return route.fulfill({ json: ESCENARIOS });
    if (ruta === "/sucesos/indicadores") return route.fulfill({ json: this.indicadores(consulta) });
    if (ruta === "/sucesos/parte-diario") return route.fulfill({ json: this.parte(consulta) });
    const documento = ruta.match(/^\/sucesos\/documentos\/([^/]+)$/);
    if (documento) return this.versiones(route, decodeURIComponent(documento[1] ?? ""));

    const delSuceso = ruta.match(/^\/sucesos\/([^/]+)(\/.*)?$/);
    const s = this.sucesos.get(decodeURIComponent(delSuceso?.[1] ?? ""));
    if (!s) return problema(route, 404, "No existe el suceso");
    switch (delSuceso?.[2] ?? "") {
      case "":
        return route.fulfill({ json: this.detalle(s) });
      case "/avisos":
        return route.fulfill({ json: { sucesoId: s.id, avisos: [], enviados: [] } });
      case "/normalizacion":
        return s.normalizacion
          ? route.fulfill({ json: this.normalizacionDe(s, s.normalizacion) })
          : problema(route, 404, "El suceso todavía no se normalizó");
      case "/convenio-de-pasajeros":
        return problema(route, 404, "El suceso no tiene convenio de pasajeros");
      case "/personas/cantidad":
        return route.fulfill({ json: this.cantidadDePersonas(s) });
      case "/pedidos-de-informe/cantidad":
        return route.fulfill({ json: this.cantidadDePedidos(s) });
      case "/pedidos-de-informe":
        return route.fulfill({ json: { sucesoId: s.id, pedidos: [] } });
      case "/expediente":
        return s.documentos.length > 0
          ? route.fulfill({ json: this.expediente(s) })
          : problema(route, 404, "El expediente todavía no se abrió");
      case "/evidencias":
        return route.fulfill({ json: { sucesoId: s.id, evidencias: s.evidencias.map((e) => this.evidencia(s, e)) } });
      case "/investigacion":
        return s.informe
          ? route.fulfill({ json: this.informeDe(s, s.informe) })
          : problema(route, 404, "Todavía no hay informe de investigación");
      case "/medidas":
        return route.fulfill({ json: { sucesoId: s.id, medidas: [] } });
      case "/dano":
        return problema(route, 404, "El suceso no tiene daños por terceros");
      case "/recurrencia":
        return route.fulfill({ json: { recurrente: false, kilometro: s.km, pasoANivel: null, antecedentes: [] } });
      default:
        return problema(route, 404, "No existe en la API de sucesos de prueba");
    }
  }

  /**
   * Alta (REQ-SUC-001): la regla de los once datos es la del módulo (`once-datos-de-prueba.ts`, comparada con la API
   * real en `src/onceDatosDePrueba.test.ts`). Sin la hora del suceso y la de conocimiento válidas, el ramal o el km no
   * hay suceso, y las marcas «no aplica» inválidas se rechazan; si no, queda «registrado» con lo que le falta. Antes
   * pasa por el esquema de la real (T1-185): `required`, `pattern`, `maxLength`, la coerción de tipos y el descarte de
   * lo no declarado son los de Fastify, y lo que la real rechaza es 400 con el mismo error.
   */
  private async registrar(route: Route, cuerpo: unknown) {
    const falla = this.falla;
    this.falla = null;
    if (falla === "sin-guardar") return problema(route, 503, "Servicio no disponible");
    const validado = await validarAlta(cuerpo);
    if ("errores" in validado) return problema(route, 400, TITULO_DEL_400, { errores: validado.errores });
    const alta = validado.cuerpo as AltaDeSuceso;
    const revision = revisarAlta(alta);
    if (revision.estado !== 201)
      return problema(route, revision.estado, revision.titulo, { errores: revision.errores });
    const suceso = this.crear(alta, revision.datosFaltantes, true);
    if (falla === "guardada") return problema(route, 503, "Servicio no disponible");
    return route.fulfill({ status: 201, json: this.registrado(suceso) });
  }

  /**
   * `POST /sucesos/altas-propias/verificacion` (T1-327; REQ-SUC-001; contrato 24.3.1): si un alta que falló sin
   * respuesta quedó registrada, con la regla de `buscarAltaPropia`. Coinciden las que registró la persona de la sesión
   * con todo el contenido (normalizado como al guardarlo) desde el primer envío, con el margen de la real; la más
   * reciente primero, hasta cinco. Un cuerpo que el alta rechazaría (422) no pudo registrarse: lista vacía.
   */
  private async verificarAltaPropia(route: Route, cuerpo: unknown) {
    const validado = await validarVerificacion(cuerpo);
    if ("errores" in validado) return problema(route, 400, TITULO_DEL_400, { errores: validado.errores });
    const alta = validado.cuerpo.alta as AltaDeSuceso;
    if (revisarAlta(alta).estado !== 201) return route.fulfill({ json: { sucesos: [] } });
    const contenido = contenidoGuardado(alta);
    const desde = this.ahora() - validado.cuerpo.transcurridoMs - MARGEN_DE_LA_VERIFICACION_MS;
    const sucesos = [...this.sucesos.values()]
      .filter((s) => s.propia && s.registradoEn >= desde && isDeepStrictEqual(contenidoGuardado(s.alta), contenido))
      .sort((a, b) => b.registradoEn - a.registradoEn)
      .slice(0, 5);
    return route.fulfill({ json: { sucesos: sucesos.map((s) => this.registrado(s)) } });
  }

  /** El suceso nuevo, «registrado», con el número correlativo de su línea y el año del suceso. */
  private crear(alta: AltaDeSuceso, datosFaltantes: string[], propia: boolean): Estado {
    const correlativo = this.sucesos.size + 1;
    const anio = (alta.horaSuceso ?? "").slice(0, 4);
    const horaSuceso = new Date(alta.horaSuceso ?? "").toISOString();
    const suceso: Estado = {
      id: `suc_e2e_${correlativo}`,
      numero: `${alta.linea.slice(0, 3).toUpperCase()}-${anio}-${String(correlativo).padStart(4, "0")}`,
      linea: alta.linea,
      ramal: alta.ramal ?? "",
      km: alta.km ?? 0,
      estado: "registrado",
      version: 1,
      fueraDeLaConcesion: false,
      datosFaltantes,
      alta,
      registradoEn: this.ahora(),
      propia,
      horaSuceso,
      horaConocimiento: new Date(alta.horaConocimiento ?? "").toISOString(),
      inicioTrabajos: null,
      normalizacion: null,
      documentos: [],
      evidencias: [],
      informe: null,
      reservados: { personas: [], documentos: [], pedidosDeInforme: [] },
    };
    this.sucesos.set(suceso.id, suceso);
    return suceso;
  }

  /** `GET /sucesos/:id/personas/cantidad` (T1-25): cuántos hay, nunca quiénes (`contarPersonas` del módulo). */
  private cantidadDePersonas(s: Estado) {
    const personas = s.reservados.personas;
    return {
      sucesoId: s.id,
      testigos: personas.filter((p) => p.rol === "testigo").length,
      victimas: personas.filter((p) => p.rol === "victima").length,
      lesiones: personas.filter((p) => (p.lesiones ?? "").trim() !== "").length,
    };
  }

  /** `GET /sucesos/:id/pedidos-de-informe/cantidad` (T1-25): cuántos pedidos y cuántos con descargo. */
  private cantidadDePedidos(s: Estado) {
    const pedidos = s.reservados.pedidosDeInforme;
    return { pedidos: pedidos.length, descargos: pedidos.filter((p) => p.descargo !== null).length };
  }

  /**
   * `POST /sucesos/:id/datos-reservados/lecturas` (T1-87; REQ-SUC-007 y REQ-SUC-024; Ley 25.326), en el orden de la
   * real: sin el rol `datos_reservados` en el token, 403 (el plugin de identidad, ADR 0004); el cuerpo pasa por
   * `pedidoDeLectura` (400), con la réplica del esquema y las opciones de Ajv de Fastify (`validarLectura`, T1-245); sin
   * motivo, o con uno de más de 500 caracteres, 422 (`validarMotivoDeLectura`, que el caso de uso aplica antes de cargar
   * el suceso); el suceso tiene que existir (404). Lo leído va con `cache-control: no-store`, y las huellas,
   * recalculadas del contenido.
   */
  private async leerReservados(route: Route, id: string, autorizacion: string | null, cuerpo: unknown) {
    if (!rolesDe(autorizacion).includes("datos_reservados")) {
      return problema(route, 403, "Acción no permitida", {
        codigo: "prohibido",
        detail: "No tenés permiso para esta acción",
      });
    }
    const validado = await validarLectura(cuerpo);
    if ("errores" in validado) {
      return problema(route, 400, TITULO_DEL_400, { codigo: "validacion", errores: validado.errores });
    }
    const motivo = validado.cuerpo.motivo.trim();
    if (!motivo || motivo.length > MOTIVO_MAXIMO) {
      return problema(route, 422, "Falta el motivo de la lectura", {
        codigo: "motivo-obligatorio",
        errores: [{ campo: "motivo", mensaje: `Motivo de la lectura, hasta ${MOTIVO_MAXIMO} caracteres` }],
      });
    }
    const s = this.sucesos.get(id);
    // El 404 de `sucesoAutorizado` en la real, con su título y su código.
    if (!s) return problema(route, 404, "Suceso no encontrado", { codigo: "no-encontrado" });
    this.lecturas.push({ sucesoId: s.id, motivo });
    const r = s.reservados;
    const conHuella = <T extends { contenido: Record<string, unknown> }>(x: T) => ({
      ...x,
      huella: huellaDe(JSON.stringify(x.contenido)),
    });
    return route.fulfill({
      headers: { "cache-control": "no-store" },
      json: {
        sucesoId: s.id,
        personas: r.personas,
        documentos: r.documentos.map((d) => ({ ...d, versiones: d.versiones.map(conHuella) })),
        pedidosDeInforme: r.pedidosDeInforme.map((p) => ({
          ...conHuella(p),
          descargo: p.descargo && conHuella(p.descargo),
        })),
      },
    });
  }

  private informar(route: Route, id: string) {
    const suceso = this.sucesos.get(id);
    if (!suceso) return problema(route, 404, "No existe el suceso");
    if (suceso.estado === "informado") return problema(route, 409, "El suceso ya fue informado");
    if (suceso.datosFaltantes.length > 0) {
      return problema(route, 422, "Faltan datos de los once para informar", {
        errores: suceso.datosFaltantes.map((campo) => ({ campo, mensaje: "Falta este dato o su «no aplica»" })),
      });
    }
    suceso.estado = "informado";
    suceso.version += 1;
    return route.fulfill({ json: this.registrado(suceso) });
  }

  /** Lo que responden el alta y el paso a informado (`SucesoRegistrado` de la pantalla del aviso). */
  private registrado(s: Estado): SucesoFalso {
    const { id, numero, linea, ramal, km, estado, version, fueraDeLaConcesion, datosFaltantes } = s;
    return { id, numero, linea, ramal, km, estado, version, fueraDeLaConcesion, datosFaltantes };
  }

  /** `GET /sucesos/:id` (T1-22): el suceso con sus relojes, sin el conductor ni el jefe de tren (Ley 25.326). */
  private detalle(s: Estado) {
    const a = s.alta;
    return {
      ...this.registrado(s),
      investigacion: investigacionDe(s),
      clase: a.clase,
      categoria: a.categoria,
      subtipo: null,
      gravedad: a.gravedad,
      horaSuceso: s.horaSuceso,
      horaConocimiento: s.horaConocimiento,
      conTerceros: false,
      victimas: { fatales: 0, heridosGraves: 0, heridosLeves: 0 },
      interrumpe: a.interrumpe,
      afectaViaPrincipal: a.afectaViaPrincipal,
      marcas: { incendio: false, derrame: false, danoAmbiental: false },
      tren: a.tren,
      locomotora: a.locomotora,
      origen: a.origen,
      destino: a.destino,
      magnitud: a.magnitud,
      danosViaM: a.danosViaM,
      clima: a.clima,
      accesoVehicular: a.accesoVehicular,
      otrosDatos: a.otrosDatos,
      noAplica: a.noAplica,
      motivosDeHechoRelevante: [],
      inicioTrabajos: s.inicioTrabajos,
      normalizadoEn: s.normalizacion?.en ?? null,
      relojes: relojesDe(s).map(({ clave, tipo, inicio, vence, cumplidoEn }) => ({
        clave,
        tipo,
        inicio,
        vence,
        cumplidoEn,
        descartadoEn: null,
      })),
    };
  }

  /** `GET /sucesos/:id/normalizacion` (T1-28): la hora, la interrupción y la precaución de velocidad. */
  private normalizacionDe(s: Estado, n: Normalizacion) {
    const minutos = Math.floor((Date.parse(n.en) - Date.parse(s.horaSuceso)) / MINUTO_MS);
    return {
      normalizadoEn: n.en,
      interrupcion: s.alta.interrumpe ? { desde: s.horaSuceso, hasta: n.en, minutos } : null,
      danosEnLaVia: this.conDanosEnLaVia(s),
      boletinDePrecaucion: n.boletinDePrecaucion,
      fundamentoSinPrecaucion: n.fundamentoSinPrecaucion,
    };
  }

  /** `GET /sucesos/:id/investigacion` (REQ-SUC-009): el informe interno, con contenido sintético al firmarlo. */
  private informeDe(s: Estado, { firmadoEn }: { firmadoEn: string | null }) {
    const contenido = {
      causas: firmadoEn ? ["Causa sintética"] : [],
      conclusiones: firmadoEn ? "Conclusiones sintéticas" : null,
      fundamentoSinMedidas: firmadoEn ? "Fundamento sintético" : null,
      cronograma: [],
    };
    return {
      id: `inv_${s.id}`,
      sucesoId: s.id,
      ...contenido,
      firmado: firmadoEn !== null,
      firmadoPor: firmadoEn && "u-e2e",
      firmadoEn,
      huella: firmadoEn && huellaDe(JSON.stringify(contenido)),
      version: firmadoEn ? 2 : 1,
    };
  }

  /** `GET /sucesos/:id/expediente` (T1-24): los documentos con su versión vigente y lo que falta. */
  private expediente(s: Estado) {
    const documentos = s.documentos.map((d) => ({
      id: d.id,
      sucesoId: s.id,
      tipo: d.tipo,
      nombre: d.nombre,
      formulario: d.formulario,
      reservado: false,
      versionId: `${d.id}_v1`,
      version: 1,
      contenido: d.contenido,
      huella: huellaDe(JSON.stringify(d.contenido)),
      motivo: null,
      firmas: d.firmas.map((firmante, i) => ({
        id: `${d.id}_firma_${i + 1}`,
        firmante,
        firmadoPor: "u-e2e",
        firmadoEn: d.registradoEn,
      })),
      registradoPor: "u-e2e",
      registradoEn: d.registradoEn,
    }));
    const informe = s.documentos.find((d) => d.tipo === INFORME_SECTORIAL.tipo);
    const firmasQueFaltan = INFORME_SECTORIAL.firmas.filter((f) => !informe?.firmas.includes(f));
    const faltante = (motivo: "falta" | "incompleto", firmas: string[], detalle: string) => ({
      tipo: INFORME_SECTORIAL.tipo,
      nombre: INFORME_SECTORIAL.nombre,
      formulario: INFORME_SECTORIAL.formulario,
      motivo,
      documentoId: informe?.id ?? null,
      firmas,
      campos: [],
      detalle,
    });
    const faltantes = !informe
      ? [faltante("falta", [], `Falta ${INFORME_SECTORIAL.nombre} (${INFORME_SECTORIAL.formulario})`)]
      : firmasQueFaltan.length > 0
        ? [faltante("incompleto", firmasQueFaltan, `Al ${INFORME_SECTORIAL.nombre.toLowerCase()} le faltan firmas`)]
        : [];
    const reloj = relojesDe(s).find((r) => r.tipo === "expediente");
    return {
      id: `exp_${s.id}`,
      sucesoId: s.id,
      numero: s.numero,
      conOperador: false,
      conDanos: false,
      pasoANivel: null,
      empresaOperadora: null,
      version: s.documentos.length,
      presentadoEn: null,
      presentadoPor: null,
      reloj: reloj ? { inicio: reloj.inicio, vence: reloj.vence, cumplidoEn: null } : null,
      completo: faltantes.length === 0,
      requisitos: [INFORME_SECTORIAL],
      faltantes,
      documentos,
      // Técnico 8.3.4: el expediente se conserva treinta años.
      conservarHasta: `${Number(s.horaSuceso.slice(0, 4)) + 30}-12-31`,
      registradoPor: "u-e2e",
      registradoEn: s.documentos[0]?.registradoEn ?? s.horaSuceso,
      actualizadoEn: s.documentos.at(-1)?.registradoEn ?? s.horaSuceso,
    };
  }

  private evidencia(s: Estado, e: EvidenciaFalsa) {
    return {
      id: e.id,
      sucesoId: s.id,
      clave: `sucesos/${s.id}/${e.id}`,
      version: "v1",
      huella: huellaDe(e.contenido),
      tipo: e.tipo,
      tamano: Buffer.byteLength(e.contenido),
      nombreDeArchivo: e.nombreDeArchivo,
      descripcion: e.descripcion,
      autor: "dispositivo:camara-e2e",
      capturadaEn: e.capturadaEn,
      origenDeCaptura: "dispositivo",
      cargadaPor: "u-e2e",
      cargadaEn: e.capturadaEn,
    };
  }

  /** `GET /sucesos/documentos/:id`: el documento con todas sus versiones (acá, una sola). */
  private versiones(route: Route, id: string) {
    for (const s of this.sucesos.values()) {
      const documento = this.expediente(s).documentos.find((d) => d.id === id);
      if (!documento) continue;
      const { versionId, version, contenido, huella, motivo, firmas, registradoPor, registradoEn } = documento;
      const unica = { id: versionId, numero: version, contenido, huella, motivo, firmas, registradoPor, registradoEn };
      return route.fulfill({ json: { ...documento, versiones: [unica] } });
    }
    return problema(route, 404, "No existe el documento");
  }

  /** `POST /sucesos/:id/expediente/verificacion` (REQ-SUC-010): recalcula las huellas; nada cambió, todo íntegro. */
  private verificar(route: Route, id: string) {
    const s = this.sucesos.get(id);
    if (!s) return problema(route, 404, "No existe el suceso");
    return route.fulfill({
      json: {
        sucesoId: s.id,
        verificadaEn: new Date(this.ahora()).toISOString(),
        integro: true,
        evidencias: s.evidencias.map((e) => ({ id: e.id, huella: huellaDe(e.contenido), estado: "integra" })),
        documentos: this.expediente(s).documentos.map((d) => ({
          documentoId: d.id,
          tipo: d.tipo,
          version: d.version,
          estado: "integra",
        })),
      },
    });
  }

  private enElAlcance(consulta: URLSearchParams) {
    const linea = consulta.get("linea");
    const ramal = consulta.get("ramal");
    return [...this.sucesos.values()].filter((s) => (!linea || s.linea === linea) && (!ramal || s.ramal === ramal));
  }

  /**
   * `GET /sucesos/tablero` (REQ-SUC-034): los sucesos abiertos con sus relojes, el vencimiento más próximo primero; con
   * `investigacion`, solo los que están en esa situación (T1-384).
   */
  private tablero(consulta: URLSearchParams) {
    const ahora = this.ahora();
    const investigacion = consulta.get("investigacion");
    const elegidos = this.enElAlcance(consulta).filter((s) => !investigacion || investigacionDe(s) === investigacion);
    const sucesos = elegidos.map((s) => {
      const relojes = relojesDe(s).map((r) => ({ ...r, estado: estadoDelReloj(r, ahora), exposicion: null }));
      const pendientes = relojes.filter((r) => !r.cumplidoEn).map((r) => r.vence);
      return {
        id: s.id,
        numero: s.numero,
        linea: s.linea,
        ramal: s.ramal,
        km: s.km,
        estado: s.estado,
        investigacion: investigacionDe(s),
        clase: s.alta.clase,
        gravedad: s.alta.gravedad,
        horaSuceso: s.horaSuceso,
        proximoVencimiento: pendientes.sort()[0] ?? null,
        relojes,
      };
    });
    sucesos.sort((a, b) => (a.proximoVencimiento ?? "~").localeCompare(b.proximoVencimiento ?? "~"));
    return {
      calculadoEn: new Date(ahora).toISOString(),
      escenario: null,
      advertencia: ESCENARIOS.advertencia,
      sucesos,
      siguiente: null,
    };
  }

  /** `GET /sucesos/indicadores` (REQ-SUC-035; SO-PE-001 V.1.12): cuántos hubo por clase y por gravedad. */
  private indicadores(consulta: URLSearchParams) {
    const desde = consulta.get("desde") ?? "";
    const hasta = consulta.get("hasta") ?? "";
    const delPeriodo = this.enElAlcance(consulta).filter((s) => {
      const dia = diaOficial(Date.parse(s.horaSuceso));
      return dia >= desde && dia <= hasta;
    });
    const contar = (clave: (s: Estado) => string, nombres: Record<string, string>) => {
      const cuentas = new Map<string, number>();
      for (const s of delPeriodo) cuentas.set(clave(s), (cuentas.get(clave(s)) ?? 0) + 1);
      return [...cuentas].map(([id, cantidad]) => ({ id, nombre: nombres[id] ?? id, cantidad }));
    };
    return {
      periodo: { desde, hasta },
      total: delPeriodo.length,
      porClase: contar((s) => s.alta.clase, NOMBRES_DE_CLASE),
      porGravedad: contar((s) => s.alta.gravedad, NOMBRES_DE_GRAVEDAD),
    };
  }

  /**
   * `GET /sucesos/parte-diario` (REQ-SUC-018; SO-PE-001 V.1.12), con la regla de `dominio/parteYRegistro.ts`: lo
   * ocurrido ese día, lo anterior que sigue abierto, los hitos registrados ese día y los cortes de vía vigentes al corte.
   */
  private parte(consulta: URLSearchParams) {
    const dia = consulta.get("dia") ?? diaOficial(this.ahora());
    const inicio = Date.parse(`${dia}T00:00:00.000-03:00`);
    const corte = Math.min(this.ahora(), finDelDia(dia));
    const hasta = (iso: string | null | undefined) => (iso && Date.parse(iso) <= corte ? iso : null);
    const visibles = this.enElAlcance(consulta).filter((s) => Date.parse(s.horaSuceso) <= corte);
    const novedad = (s: Estado) => ({
      sucesoId: s.id,
      numero: s.numero,
      linea: s.linea,
      ramal: s.ramal,
      km: s.km,
      horaSuceso: s.horaSuceso,
      clase: s.alta.clase,
      categoria: s.alta.categoria,
      subtipo: null,
      gravedad: s.alta.gravedad,
      interrumpe: s.alta.interrumpe,
      victimas: { fatales: 0, heridosGraves: 0, heridosLeves: 0 },
      normalizadoEn: hasta(s.normalizacion?.en),
      cerradoEn: null,
    });
    const ampliaciones = visibles
      .flatMap((s) => [
        ...(s.inicioTrabajos ? [{ s, tipo: "inicio_de_trabajos", en: s.inicioTrabajos }] : []),
        ...(s.normalizacion ? [{ s, tipo: "normalizacion", en: s.normalizacion.en }] : []),
      ])
      .filter((h) => Date.parse(h.en) >= inicio && Date.parse(h.en) <= corte)
      .sort((a, b) => a.en.localeCompare(b.en))
      .map((h) => ({ sucesoId: h.s.id, numero: h.s.numero, tipo: h.tipo, en: h.en }));
    return {
      dia,
      corte: new Date(corte).toISOString(),
      completo: corte === finDelDia(dia),
      seRemite: true,
      filtro: { linea: consulta.get("linea") },
      novedadesDelDia: visibles.filter((s) => Date.parse(s.horaSuceso) >= inicio).map(novedad),
      novedadesAnteriores: visibles.filter((s) => Date.parse(s.horaSuceso) < inicio).map(novedad),
      ampliaciones,
      cortesDeVia: visibles
        .filter((s) => s.alta.interrumpe && !hasta(s.normalizacion?.en))
        .map((s) => ({
          sucesoId: s.id,
          numero: s.numero,
          linea: s.linea,
          ramal: s.ramal,
          km: s.km,
          desde: s.horaSuceso,
          minutos: Math.floor((corte - Date.parse(s.horaSuceso)) / MINUTO_MS),
        })),
    };
  }
}

/** `GET /sucesos/escenarios-de-peaje` (REQ-SUC-036): la exposición de referencia, nunca un monto exigible. */
const ESCENARIOS = {
  upPorPeajeMaximo: 100,
  advertencia: "Valores de referencia para la gestión interna; no son montos exigibles",
  escenarios: [
    { id: "tope_belgrano", nombre: "Tope del Belgrano", linea: "belgrano", peajeMaximo: 25.97, norma: "Anexo IV 3" },
  ],
};

function problema(route: Route, estado: number, titulo: string, extra: Record<string, unknown> = {}) {
  return route.fulfill({
    status: estado,
    contentType: "application/problem+json",
    body: JSON.stringify({ type: "about:blank", title: titulo, status: estado, ...extra }),
  });
}
