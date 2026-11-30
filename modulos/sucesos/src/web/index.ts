// Pantallas del módulo de sucesos (ADR 0010): el aviso nuevo (T1-26), que crea sucesos y por eso es de escritura (la
// CNRT no la ve: técnico 10.2), y el detalle del suceso (T1-37), de lectura: la CNRT también lo consulta. Las
// siguientes las suman las tareas de pantallas (tablero T1-38, expediente T1-39). Cada componente se carga recién
// cuando alguien visita su página.
//
// `apps/web` monta `paginas` bajo `/modulos/sucesos` (T1-65) y fija ese inventario en su test. Montar una página nueva
// es tarea de `apps/web` (ADR 0010; T1-37: «montarlas en apps/web es otra tarea»): `paginasDelModulo` las declara todas,
// validadas juntas, y la web pasa a importarla cuando monte el detalle.
import { type DescriptorDePagina, definirPaginas } from "@crm/ui";

const avisoNuevo: DescriptorDePagina = {
  ruta: "/nuevo",
  miga: "Aviso nuevo",
  ancho: "completo",
  permiso: "escribir",
  componente: () => import("./AvisoNuevo.tsx"),
};

const detalle: DescriptorDePagina = {
  ruta: "/$id",
  miga: "Detalle del suceso",
  ancho: "lectura",
  permiso: "leer",
  componente: () => import("./DetalleDelSuceso.tsx"),
};

/** Todas las páginas del módulo. */
export const paginasDelModulo = definirPaginas([avisoNuevo, detalle]);

/** Las que `apps/web` monta hoy (T1-65). */
export const paginas = definirPaginas([avisoNuevo]);
