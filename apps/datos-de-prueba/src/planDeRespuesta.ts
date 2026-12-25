// El plan de respuesta ante emergencias (T1-441; contrato 7.6.2 y técnico 8.1): versiones, cambios significativos,
// simulacros, padrón y capacitaciones, y los contactos y recursos que se proponen en un suceso. Belgrano tiene un plan
// vigente; San Martín, uno sin comunicar; Urquiza, ninguno, y le rigen los documentos del anexo 1.
import {
  type CargaDeModulo,
  type Contexto,
  conLaClave,
  contar,
  deEstaCarga,
  diaDeHace,
  LINEAS,
  listar,
  type Tramo,
} from "./contexto.ts";
import { claveDelTexto, legajo, NOMBRES, telefono, texto, textoConClave } from "./ficticios.ts";
import type { Cliente } from "./sucesos.ts";
import type { Linea } from "./ubicaciones.ts";

const PLAN = "/sucesos/plan-de-respuesta";
const VERSIONES = `${PLAN}/versiones`;
const CAMBIOS = `${PLAN}/cambios-significativos`;
const SIMULACROS = `${PLAN}/simulacros`;
const PERSONAL = `${PLAN}/personal`;
const CAPACITACIONES = `${PLAN}/capacitaciones`;
const CONTACTOS = "/sucesos/contactos-de-emergencia";
const RECURSOS = "/sucesos/recursos-de-auxilio";

type Cambio = { id: string; descripcion: string; pendiente: boolean };
type Version = {
  id: string;
  linea: string;
  titulo: string;
  comunicadaEl: string | null;
  coordinaciones: { operador: string; registradoPor: string }[];
  registradoPor: string;
  version: number;
};

/** Técnico 8.1.4: el de Belgrano lo atiende la segunda versión; el de Urquiza abre una revisión pendiente. */
const CASOS_DE_CAMBIO: readonly { clave: string; linea: Linea; tipo: string; hace: number }[] = [
  { clave: "CAMBIO-ATENDIDO", linea: "belgrano", tipo: "infraestructura", hace: 40 },
  { clave: "CAMBIO-PENDIENTE", linea: "urquiza", tipo: "operacion", hace: 20 },
];

async function cargarCambios(
  cliente: Cliente,
  { referencia }: Contexto,
  deUnaPersona: ReadonlySet<string>,
): Promise<Map<string, string>> {
  const existentes = await listar<Cambio>(cliente, CAMBIOS, "cambios");
  const ids = new Map<string, string>();
  for (const { clave, linea, tipo, hace } of CASOS_DE_CAMBIO) {
    if (deUnaPersona.has(linea)) continue;
    const cambio =
      conLaClave(existentes, clave, (c) => [c.descripcion]) ??
      (await cliente.hacer<Cambio>("concesionario", CAMBIOS, {
        linea,
        tipo,
        descripcion: textoConClave(clave, "cambio inventado que obliga a revisar el plan"),
        ocurridoEl: diaDeHace(referencia, hace),
      }));
    ids.set(clave, cambio.id);
  }
  return ids;
}

const OPERADOR_COORDINADO = texto("operador inventado");
const CASOS_DE_VERSION: readonly {
  clave: string;
  linea: Linea;
  revisada: number;
  comunicada: number | null;
  atiende?: string;
}[] = [
  { clave: "PLAN-VIGENTE", linea: "belgrano", revisada: 200, comunicada: 190 },
  { clave: "PLAN-REVISADO", linea: "belgrano", revisada: 10, comunicada: null, atiende: "CAMBIO-ATENDIDO" },
  { clave: "PLAN-SIN-COMUNICAR", linea: "san-martin", revisada: 30, comunicada: null },
];

/**
 * Las líneas que ya tienen un plan de una persona. El que rige sale de todas las versiones de la línea, y un cambio le
 * abre una revisión pendiente (técnico 8.1.4): ahí no entran las versiones ni los cambios de la carga.
 */
const lineasConPlanDeUnaPersona = (versiones: readonly Version[]) =>
  new Set(versiones.filter((v) => claveDelTexto(v.titulo) === null).map((v) => v.linea));

/** Contrato 7.6.2.1 a 7.6.2.3: cada revisión es una versión; se coordina con los operadores y se comunica a la CNRT. */
async function cargarVersiones(cliente: Cliente, contexto: Contexto, faltan: string[]) {
  const { referencia } = contexto;
  const existentes = await listar<Version>(cliente, VERSIONES, "versiones");
  const deUnaPersona = lineasConPlanDeUnaPersona(existentes);
  for (const linea of deUnaPersona) {
    faltan.push(
      `Plan de respuesta de ${linea}: ya tiene versiones de una persona, y no se le agregan otras ni cambios significativos`,
    );
  }
  const cambios = await cargarCambios(cliente, contexto, deUnaPersona);
  for (const { clave, linea, revisada, comunicada, atiende } of CASOS_DE_VERSION) {
    if (deUnaPersona.has(linea)) continue;
    let version =
      conLaClave(existentes, clave, (v) => [v.titulo]) ??
      (await cliente.hacer<Version>("concesionario", VERSIONES, {
        linea,
        titulo: textoConClave(clave, "plan de respuesta inventado"),
        documento: texto("documento inventado, sin valor"),
        revisadaEl: diaDeHace(referencia, revisada),
        motivo: texto(atiende ? "revisión por un cambio inventado" : "revisión anual inventada"),
        responsable: texto("Seguridad Operacional"),
        vigenteDesde: diaDeHace(referencia, revisada),
        ...(atiende ? { cambiosAtendidos: [cambios.get(atiende)] } : {}),
      }));
    if (comunicada === null || version.comunicadaEl) continue;
    const propia =
      deEstaCarga(version.registradoPor) &&
      version.version === 1 &&
      version.coordinaciones.every((c) => deEstaCarga(c.registradoPor) && c.operador === OPERADOR_COORDINADO);
    if (!propia) {
      faltan.push(`Plan de respuesta, comunicación de ${clave} a la CNRT: lo cargó o lo coordinó una persona`);
      continue;
    }
    if (!version.coordinaciones.length) {
      version = await cliente.hacer<Version>("concesionario", `${VERSIONES}/${version.id}/coordinaciones`, {
        operador: OPERADOR_COORDINADO,
        coordinadaEl: diaDeHace(referencia, comunicada),
        constancia: texto("nota inventada de coordinación"),
      });
    }
    await cliente.hacer("concesionario", `${VERSIONES}/${version.id}/comunicacion`, {
      comunicadaEl: diaDeHace(referencia, comunicada),
      constancia: texto("constancia inventada"),
      version: version.version,
    });
  }
}

/** Contrato 7.6.2.4: un simulacro con un organismo, con una acción cumplida y otra pendiente. */
async function cargarSimulacros(cliente: Cliente, { referencia }: Contexto, { linea, ramal, kmDesde }: Tramo) {
  const existentes = await listar<{ escenario: string; resultados: string }>(cliente, SIMULACROS, "simulacros");
  const clave = "SIMULACRO";
  if (conLaClave(existentes, clave, (s) => [s.escenario, s.resultados])) return;
  const accion = (que: string) => ({ descripcion: texto(que), responsable: texto("Seguridad Operacional") });
  await cliente.hacer("concesionario", SIMULACROS, {
    linea,
    ramal,
    km: kmDesde,
    fecha: diaDeHace(referencia, 60),
    escenario: textoConClave(clave, "derrame inventado en un paso a nivel"),
    participantes: [
      { tipo: "organismo", nombre: texto("cuartel de bomberos inventado") },
      { tipo: "propio", nombre: texto("cuadrilla inventada") },
    ],
    resultados: textoConClave(clave, "el aviso tardó más de lo previsto"),
    acciones: [
      {
        ...accion("repetir la práctica del aviso"),
        vence: diaDeHace(referencia, 30),
        estado: "cumplida",
        evidencia: { referencia: texto("acta inventada de la práctica") },
      },
      { ...accion("actualizar los contactos del ramal"), vence: diaDeHace(referencia, -30), estado: "pendiente" },
    ].map((a) => ({ evidencia: null, ...a })),
  });
}

/** Legajos que ningún suceso de la carga usa. Las dos primeras personas asisten; a las otras les falta. */
const PADRON = [9001, 9002, 9003, 9004].map((n, i) => ({
  legajo: legajo(n),
  nombre: NOMBRES[i + 6] as string,
  categoria: i % 2 ? "jerarquico" : "operativo",
}));

/** Técnico 8.1.7 inc. 3: el padrón del personal y una capacitación a la que asistió la mitad. */
async function cargarCapacitacion(cliente: Cliente, { referencia }: Contexto) {
  const padron = await listar<{ legajo: string }>(cliente, PERSONAL, "personal");
  for (const persona of PADRON) {
    if (padron.some((p) => p.legajo === persona.legajo)) continue;
    await cliente.hacer("concesionario", PERSONAL, { linea: "belgrano", ...persona });
  }
  type Capacitacion = { contenido: string; constancia: string };
  const existentes = await listar<Capacitacion>(cliente, CAPACITACIONES, "capacitaciones");
  const clave = "CAPACITACION";
  if (conLaClave(existentes, clave, (c) => [c.contenido, c.constancia])) return;
  await cliente.hacer("concesionario", CAPACITACIONES, {
    linea: "belgrano",
    fecha: diaDeHace(referencia, 50),
    contenido: textoConClave(clave, "curso inventado de respuesta a emergencias"),
    instructor: texto("instructor inventado"),
    asistentes: PADRON.slice(0, 2).map((p) => p.legajo),
    constancia: textoConClave(clave, "planilla inventada de asistencia"),
  });
}

/** Los de emergencias son de una provincia; el centro de control y la guardia legal, del ramal (SO-001 IV.3.3). */
const TIPOS_DE_CONTACTO: readonly { tipo: string; que: string; provincia?: string }[] = [
  { tipo: "centro_de_control", que: "centro de control inventado" },
  { tipo: "guardia_legal", que: "guardia legal inventada" },
  { tipo: "policia", que: "comisaría inexistente", provincia: "AR-X" },
  { tipo: "bomberos", que: "cuartel inexistente", provincia: "AR-X" },
  { tipo: "emergencias_medicas", que: "servicio de ambulancias inexistente", provincia: "AR-X" },
  { tipo: "defensa_civil", que: "oficina inexistente", provincia: "AR-X" },
];
const TIPOS_DE_RECURSO = [
  { tipo: "grua", que: "grúa inventada", estado: "disponible" },
  { tipo: "brigada", que: "brigada inventada", estado: "en_uso" },
  { tipo: "equipo_de_rescate", que: "equipo de rescate inventado", estado: "fuera_de_servicio" },
];

async function cargarContactosYRecursos(cliente: Cliente, tramos: readonly Tramo[]) {
  type Contacto = { nombre: string; canalAlternativo: string | null };
  const contactos = await listar<Contacto>(cliente, CONTACTOS, "contactos");
  const recursos = await listar<{ descripcion: string; base: string }>(cliente, RECURSOS, "recursos");
  let n = 900;
  for (const { linea, ramal, kmDesde } of tramos) {
    // Belgrano los tiene de todos los tipos; las otras líneas, el primero de cada lista.
    const hasta = linea === "belgrano" ? undefined : 1;
    for (const { tipo, que, provincia } of TIPOS_DE_CONTACTO.slice(0, hasta)) {
      n += 1;
      const clave = `CONTACTO-${linea}-${tipo}`;
      if (conLaClave(contactos, clave, (c) => [c.nombre, c.canalAlternativo])) continue;
      await cliente.hacer("concesionario", CONTACTOS, {
        linea,
        ramal,
        tipo,
        nombre: textoConClave(clave, que),
        telefono: telefono(n),
        canalAlternativo: textoConClave(clave, "radio inventada"),
        ...(provincia ? { provincia } : {}),
      });
    }
    for (const { tipo, que, estado } of TIPOS_DE_RECURSO.slice(0, hasta)) {
      const clave = `RECURSO-${linea}-${tipo}`;
      if (conLaClave(recursos, clave, (r) => [r.descripcion, r.base])) continue;
      await cliente.hacer("concesionario", RECURSOS, {
        linea,
        ramal,
        tipo,
        descripcion: textoConClave(clave, que),
        base: textoConClave(clave, "depósito inventado"),
        baseKm: kmDesde,
        estado,
      });
    }
  }
}

/** El tramo que se usa en cada línea. En Belgrano, uno del CC, que en su primera parte está en Córdoba (AR-X). */
const tramoDe = ({ tramos }: Contexto, linea: Linea) =>
  linea === "belgrano" ? tramos.belgrano.find((t) => t.ramal === "cc") : tramos[linea][0];

export async function cargarPlanDeRespuesta(cliente: Cliente, contexto: Contexto): Promise<CargaDeModulo> {
  const pendientes: string[] = [];
  await cargarVersiones(cliente, contexto, pendientes);
  await cargarCapacitacion(cliente, contexto);
  const tramos = LINEAS.flatMap((linea) => {
    const tramo = tramoDe(contexto, linea);
    if (!tramo) pendientes.push(`Plan de respuesta, contactos y recursos de ${linea}: su red no está cargada`);
    return tramo ? [tramo] : [];
  });
  const deBelgrano = tramos.find((t) => t.linea === "belgrano");
  if (deBelgrano) await cargarSimulacros(cliente, contexto, deBelgrano);
  await cargarContactosYRecursos(cliente, tramos);

  const contarDe = async <T>(ruta: string, lista: string, clave: (cosa: T) => string) =>
    contar(await listar<T>(cliente, ruta, lista), clave);
  return {
    cuenta: {
      ...(await contarDe<Version>(
        VERSIONES,
        "versiones",
        (v) => `versión ${v.comunicadaEl ? "comunicada" : "sin comunicar"}`,
      )),
      ...(await contarDe<Cambio>(CAMBIOS, "cambios", (c) => `cambio ${c.pendiente ? "pendiente" : "atendido"}`)),
      ...(await contarDe(SIMULACROS, "simulacros", () => "simulacro")),
      ...(await contarDe(PERSONAL, "personal", () => "persona del padrón")),
      ...(await contarDe(CAPACITACIONES, "capacitaciones", () => "capacitación")),
      ...(await contarDe(CONTACTOS, "contactos", () => "contacto")),
      ...(await contarDe<{ estado: string }>(RECURSOS, "recursos", (r) => `recurso ${r.estado}`)),
    },
    pendientes,
  };
}
