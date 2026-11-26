// Los comandos propios de la web (T0-34): los destinos del catálogo, el alcance que permite el login y las acciones
// del marco. Los módulos suman los suyos con el registro (registro.ts).

import { Keyboard, LayoutDashboard, Moon, Palette, Plus, Sun } from "lucide-react";
import type { AlcanceElegido, OpcionDeAlcance } from "../alcance/alcance.ts";
import { AREAS, MODULOS, moduloPorSlug } from "../logica/catalogo.ts";
import { ICONO_DE_MODULO } from "../shell/iconos.ts";
import type { Tema } from "../shell/tema.ts";
import type { Comando } from "./comandos.ts";

export type ParametrosDelMarco = {
  opcionesDeAlcance: readonly OpcionDeAlcance[];
  /** La clave del alcance que rige, o `null` si el usuario no tiene líneas. */
  alcanceActual: string | null;
  elegirAlcance: (alcance: AlcanceElegido) => void;
  tema: Tema;
  cambiarTema: (tema: Tema) => void;
  abrirAtajos: () => void;
  /** El slug del módulo en pantalla: suma sus acciones de contexto. */
  moduloActual: string | null;
};

const nombreDeArea = (id: string) => AREAS.find((a) => a.id === id)?.nombre ?? "";

function destinos(): Comando[] {
  const modulos: Comando[] = MODULOS.map((m) => ({
    id: `ir:/modulos/${m.slug}`,
    grupo: "ir-a",
    titulo: m.nombre,
    detalle: `${nombreDeArea(m.area)} · etapa ${m.etapa}`,
    palabras: [m.codigo, m.slug.replaceAll("-", " ")],
    destino: `/modulos/${m.slug}`,
    ...(ICONO_DE_MODULO[m.codigo] ? { icono: ICONO_DE_MODULO[m.codigo] } : {}),
  }));
  return [
    {
      id: "ir:/",
      grupo: "ir-a",
      titulo: "Panorama",
      palabras: ["inicio", "tablero"],
      destino: "/",
      icono: LayoutDashboard,
    },
    ...modulos,
    {
      id: "ir:/sistema-de-diseno",
      grupo: "ir-a",
      titulo: "Sistema de diseño",
      palabras: ["componentes", "tokens"],
      destino: "/sistema-de-diseno",
      icono: Palette,
    },
  ];
}

function alcances({ opcionesDeAlcance, alcanceActual, elegirAlcance }: ParametrosDelMarco): Comando[] {
  return opcionesDeAlcance.map((o) => ({
    id: `alcance:${o.clave}`,
    grupo: "alcance",
    titulo: o.texto,
    detalle: o.detalle,
    palabras: ["línea", "alcance", "cambiar"],
    sigla: o.sigla,
    actual: o.clave === alcanceActual,
    ejecutar: () => elegirAlcance({ linea: o.linea, ramal: o.ramal }),
  }));
}

function acciones({ tema, cambiarTema, abrirAtajos, moduloActual }: ParametrosDelMarco): Comando[] {
  const otro: Tema = tema === "oscuro" ? "claro" : "oscuro";
  const lista: Comando[] = [
    {
      id: "tema",
      grupo: "acciones",
      titulo: `Cambiar al tema ${otro}`,
      palabras: ["tema", "modo", "apariencia", otro === "oscuro" ? "noche" : "día"],
      icono: otro === "oscuro" ? Moon : Sun,
      ejecutar: () => cambiarTema(otro),
    },
    {
      id: "atajos",
      grupo: "acciones",
      titulo: "Ver atajos de teclado",
      palabras: ["ayuda", "teclas"],
      atajo: ["?"],
      icono: Keyboard,
      ejecutar: abrirAtajos,
    },
  ];
  // La acción de escritura del módulo en pantalla, la misma que su botón «Nuevo registro» (PaginaModulo).
  const modulo = moduloActual ? moduloPorSlug(moduloActual) : undefined;
  if (modulo) {
    lista.unshift({
      id: `nuevo:${modulo.slug}`,
      grupo: "acciones",
      titulo: `Nuevo registro en ${modulo.nombre}`,
      palabras: ["alta", "crear", "registrar", modulo.codigo],
      escritura: true,
      destino: `/modulos/${modulo.slug}/nuevo`,
      icono: Plus,
    });
  }
  return lista;
}

const DESTINOS = new Set(destinos().map((c) => c.destino));

/** La ruta es un destino de Ir a: al visitarla se suma a Recientes. */
export const esDestinoDelMarco = (ruta: string) => DESTINOS.has(ruta);

/** Ir a, Alcance y Acciones de la web, en el orden en que se muestran. */
export function comandosDelMarco(parametros: ParametrosDelMarco): Comando[] {
  return [...destinos(), ...alcances(parametros), ...acciones(parametros)];
}
