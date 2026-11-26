// Catálogo de módulos y etapas que arma la navegación. Sale de plan/PLAN.md: cuando un módulo se habilita,
// se actualiza acá (y su pantalla reemplaza el estado vacío de la página del módulo).

export type IdArea = "operacion" | "red" | "comercial" | "cumplimiento" | "administracion";

export type Area = { id: IdArea; nombre: string };

export type Etapa = {
  numero: number;
  nombre: string;
  objetivo: string;
  ventana: string;
  estado: "en-curso" | "pendiente" | "cerrada";
};

export type Modulo = {
  codigo: string;
  slug: string;
  nombre: string;
  area: IdArea;
  etapa: number;
  carpeta: string;
  fuente: string;
  desdeLaDemo: string | null;
};

export const AREAS: readonly Area[] = [
  { id: "operacion", nombre: "Operación" },
  { id: "red", nombre: "Red e infraestructura" },
  { id: "comercial", nombre: "Comercial" },
  { id: "cumplimiento", nombre: "Cumplimiento" },
  { id: "administracion", nombre: "Administración" },
];

export const ETAPAS: readonly Etapa[] = [
  {
    numero: 0,
    nombre: "Fundaciones",
    objetivo: "Plataforma común, shell web, CI, entornos y requisitos de las etapas 1 y 2",
    ventana: "dic 2026 – ene 2027",
    estado: "en-curso",
  },
  {
    numero: 1,
    nombre: "Transición",
    objetivo: "Sucesos migrado, red real de las tres líneas, inventario de bienes y línea de base ambiental",
    ventana: "ene – mar 2027",
    estado: "pendiente",
  },
  {
    numero: 2,
    nombre: "Toma de posesión",
    objetivo: "Tráfico, adaptador del STC, boletines de vía, acceso abierto y peaje, operativos el día 1",
    ventana: "feb – jun 2027",
    estado: "pendiente",
  },
  {
    numero: 3,
    nombre: "Cumplimiento mensual",
    objetivo: "Informes de la cláusula 24, hechos relevantes, personal, SGSO, seguros y garantías",
    ventana: "abr – jun 2027",
    estado: "pendiente",
  },
  {
    numero: 4,
    nombre: "Año 1",
    objetivo: "Mantenimiento de vía con acceso de la CNRT, obras con libros digitales y BIM, ERP",
    ventana: "2027 – 2028",
    estado: "pendiente",
  },
  {
    numero: 5,
    nombre: "Año 2",
    objetivo: "Publicación web, material rodante y clase de vía exigida a los 2 años",
    ventana: "2028 – 2029",
    estado: "pendiente",
  },
];

export const MODULOS: readonly Modulo[] = [
  {
    codigo: "SUC",
    slug: "sucesos",
    nombre: "Sucesos y emergencias",
    area: "operacion",
    etapa: 1,
    carpeta: "modulos/sucesos",
    fuente: "Técnico 8; contrato 7.6 y 24.3.1",
    desdeLaDemo: "Hecho: se migra",
  },
  {
    codigo: "TRA",
    slug: "trafico",
    nombre: "Tráfico",
    area: "operacion",
    etapa: 2,
    carpeta: "modulos/trafico",
    fuente: "Técnico 3.1, 9.1 y 9.2",
    desdeLaDemo: "Posición simulada",
  },
  {
    codigo: "BOL",
    slug: "boletines",
    nombre: "Boletines y avisos",
    area: "operacion",
    etapa: 2,
    carpeta: "modulos/boletines",
    fuente: "Técnico 5.4.4.3 y 9.3.1 inc. 2; contrato 7.3",
    desdeLaDemo: "Novedades hecho",
  },
  {
    codigo: "STC",
    slug: "control-de-trenes",
    nombre: "Control de trenes",
    area: "operacion",
    etapa: 2,
    carpeta: "modulos/stc",
    fuente: "Técnico 9.3.1 inc. 3",
    desdeLaDemo: "Simulado",
  },
  {
    codigo: "RED",
    slug: "red",
    nombre: "Red ferroviaria",
    area: "red",
    etapa: 1,
    carpeta: "modulos/red",
    fuente: "Técnico anexo III y 25.2.14.2",
    desdeLaDemo: "Ramal F1 de ejemplo",
  },
  {
    codigo: "MAN",
    slug: "mantenimiento",
    nombre: "Mantenimiento de vía",
    area: "red",
    etapa: 4,
    carpeta: "modulos/mantenimiento",
    fuente: "Técnico 10 y 26 a 28; contrato 9",
    desdeLaDemo: "Pasos a nivel",
  },
  {
    codigo: "OBR",
    slug: "obras",
    nombre: "Obras e inversiones",
    area: "red",
    etapa: 4,
    carpeta: "modulos/obras",
    fuente: "Técnico 13 a 23; contrato 8",
    desdeLaDemo: "Trabajos programados",
  },
  {
    codigo: "BIE",
    slug: "bienes",
    nombre: "Bienes e inmuebles",
    area: "red",
    etapa: 1,
    carpeta: "modulos/bienes",
    fuente: "Contrato 6, 9.5 y 10",
    desdeLaDemo: null,
  },
  {
    codigo: "MRO",
    slug: "material-rodante",
    nombre: "Material rodante",
    area: "red",
    etapa: 5,
    carpeta: "modulos/material-rodante",
    fuente: "PBCG 3.3 y anexo 6",
    desdeLaDemo: null,
  },
  {
    codigo: "ACC",
    slug: "acceso-abierto",
    nombre: "Acceso abierto y operadores",
    area: "comercial",
    etapa: 2,
    carpeta: "modulos/acceso",
    fuente: "Contrato 7.2; técnico 5.4 a 5.6",
    desdeLaDemo: "Fiscalización hecha",
  },
  {
    codigo: "PEA",
    slug: "peaje",
    nombre: "Peaje y servicios",
    area: "comercial",
    etapa: 2,
    carpeta: "modulos/peaje",
    fuente: "Contrato 13; técnico 6",
    desdeLaDemo: null,
  },
  {
    codigo: "REG",
    slug: "regulatorio",
    nombre: "Regulatorio",
    area: "cumplimiento",
    etapa: 3,
    carpeta: "modulos/regulatorio",
    fuente: "Contrato 24, 25 y 32; anexo IV",
    desdeLaDemo: "Informe mensual parcial",
  },
  {
    codigo: "SGS",
    slug: "sgso",
    nombre: "SGSO y calidad",
    area: "cumplimiento",
    etapa: 3,
    carpeta: "modulos/sgso",
    fuente: "Contrato 7.5; Res. 170/2018",
    desdeLaDemo: "Capacitación y simulacros",
  },
  {
    codigo: "AMB",
    slug: "ambiente",
    nombre: "Ambiente y social",
    area: "cumplimiento",
    etapa: 1,
    carpeta: "modulos/ambiente",
    fuente: "Contrato 19",
    desdeLaDemo: null,
  },
  {
    codigo: "PER",
    slug: "personal",
    nombre: "Personal y habilitaciones",
    area: "cumplimiento",
    etapa: 3,
    carpeta: "modulos/personal",
    fuente: "Contrato 20; convenios del anexo 4",
    desdeLaDemo: "Parcial",
  },
  {
    codigo: "FIN",
    slug: "finanzas",
    nombre: "Finanzas de la concesión",
    area: "administracion",
    etapa: 3,
    carpeta: "modulos/finanzas",
    fuente: "Contrato 8.11, 12, 22 y 24.1.3",
    desdeLaDemo: null,
  },
  {
    codigo: "ERP",
    slug: "erp",
    nombre: "Integración con el ERP",
    area: "administracion",
    etapa: 4,
    carpeta: "modulos/erp",
    fuente: "Técnico 9.3.1",
    desdeLaDemo: "Evento costos.suceso",
  },
  {
    codigo: "WEB",
    slug: "publicacion-web",
    nombre: "Publicación web",
    area: "administracion",
    etapa: 5,
    carpeta: "modulos/publicacion",
    fuente: "Técnico 5.5.1; contrato 7.3.8",
    desdeLaDemo: null,
  },
];

export function moduloPorSlug(slug: string): Modulo | undefined {
  return MODULOS.find((m) => m.slug === slug);
}

/**
 * El módulo de un camino `/modulos/<slug>/…`, o `undefined`. Vale igual para la ficha (`/modulos/$slug`) y para las
 * páginas de un módulo montado (`modulos.ts`), que cuelgan de una ruta estática sin el parámetro `slug`. Los slugs
 * son ASCII: se comparan tal como vienen, sin decodificar.
 */
export function moduloDeCamino(camino: string): Modulo | undefined {
  const slug = /^\/modulos\/([^/?#]+)/.exec(camino)?.[1];
  return slug ? moduloPorSlug(slug) : undefined;
}

export function etapaPorNumero(numero: number): Etapa | undefined {
  return ETAPAS.find((e) => e.numero === numero);
}

export function modulosPorArea(): { area: Area; modulos: Modulo[] }[] {
  return AREAS.map((area) => ({ area, modulos: MODULOS.filter((m) => m.area === area.id) }));
}
