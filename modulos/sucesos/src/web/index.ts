// Pantallas del módulo de sucesos (ADR 0010): el tablero (T1-38), portada del módulo y de lectura, a todo el ancho
// porque es un panorama; el aviso nuevo (T1-26), que crea sucesos y por eso es de escritura (la CNRT no la ve: técnico
// 10.2); el detalle del suceso (T1-37) y su expediente (T1-39), de lectura: la CNRT también los consulta, y verificar
// las huellas del expediente no cambia nada (técnico 8.3.4); y las consultas del parte diario, el registro semestral
// y el plan de respuesta (T1-40). Cada componente se carga recién cuando alguien visita su página.
//
// `apps/web` monta `paginasDelModulo` bajo `/modulos/sucesos` (T1-66, `apps/web/src/modulos.ts`) y fija ese inventario
// en su test. Montar una página nueva es tarea de `apps/web` (ADR 0010): acá solo se declara, validada con las demás.
import { type DescriptorDePagina, definirPaginas } from "@crm/ui";

const avisoNuevo: DescriptorDePagina = {
  ruta: "/nuevo",
  miga: "Aviso nuevo",
  ancho: "completo",
  permiso: "escribir",
  componente: () => import("./AvisoNuevo.tsx"),
};

const tablero: DescriptorDePagina = {
  ruta: "/",
  miga: "Tablero",
  ancho: "completo",
  permiso: "leer",
  componente: () => import("./TableroDeSucesos.tsx"),
};

const detalle: DescriptorDePagina = {
  ruta: "/$id",
  miga: "Detalle del suceso",
  ancho: "lectura",
  permiso: "leer",
  componente: () => import("./DetalleDelSuceso.tsx"),
};

const expediente: DescriptorDePagina = {
  ruta: "/$id/expediente",
  miga: "Expediente",
  ancho: "lectura",
  permiso: "leer",
  componente: () => import("./ExpedienteDelSuceso.tsx"),
};

// Las consultas del parte diario, del registro semestral y del plan de respuesta (T1-40) son de lectura: la CNRT
// también las ve (técnico 10.2). El parte y el registro van a todo el ancho por sus tablas; el plan, a ancho de lectura.
// Emitirlos y registrar su envío a la CNRT (T1-451) se ofrece adentro solo al concesionario: por eso la página es de lectura.
const parteDiario: DescriptorDePagina = {
  ruta: "/parte-diario",
  miga: "Parte diario",
  ancho: "completo",
  permiso: "leer",
  componente: () => import("./ParteDiario.tsx"),
};

const registroSemestral: DescriptorDePagina = {
  ruta: "/registro-semestral",
  miga: "Registro semestral",
  ancho: "completo",
  permiso: "leer",
  componente: () => import("./RegistroSemestral.tsx"),
};

const planDeRespuesta: DescriptorDePagina = {
  ruta: "/plan-de-respuesta",
  miga: "Plan de respuesta",
  ancho: "lectura",
  permiso: "leer",
  componente: () => import("./PlanDeRespuesta.tsx"),
};

/** Todas las páginas del módulo. */
export const paginasDelModulo = definirPaginas([
  tablero,
  avisoNuevo,
  detalle,
  expediente,
  parteDiario,
  registroSemestral,
  planDeRespuesta,
]);
