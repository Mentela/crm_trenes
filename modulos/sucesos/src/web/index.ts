// Pantallas del módulo de sucesos (ADR 0010): el tablero (T1-38), portada del módulo y de lectura, a todo el ancho
// porque es un panorama; el aviso nuevo (T1-26), que crea sucesos y por eso es de escritura (la CNRT no la ve: técnico
// 10.2), y el detalle del suceso (T1-37), de lectura: la CNRT también lo consulta, como el expediente (T1-39), que también es de lectura: verificar sus huellas no
// cambia nada (técnico 8.3.4). Cada componente se carga recién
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

/** Todas las páginas del módulo. */
export const paginasDelModulo = definirPaginas([tablero, avisoNuevo, detalle, expediente]);

/** Las que `apps/web` monta hoy (T1-65). */
export const paginas = definirPaginas([avisoNuevo]);
