// Quién sube archivos al almacén, que no deja borrar (T1-665; REQ-PLA-003): se anota antes de subir. Recorre los casos de
// uso del módulo, para que uno nuevo no quede afuera.
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

/** Suben sin anotar: directo o por estas funciones, que todavía no anotan. */
const SUBE = /\b(?:almacen\.subir|subirDocumento|subirEvidencias|subirAcuse|subirFotosDeComunicacion)\(/g;
const contar = (expresion: RegExp) =>
  Object.fromEntries(
    readdirSync(import.meta.dirname)
      .filter((nombre) => nombre.endsWith(".ts") && !nombre.endsWith(".test.ts"))
      .map((nombre) => {
        const lineas = readFileSync(path.join(import.meta.dirname, nombre), "utf8").split("\n");
        // Ni los comentarios ni la función donde se define.
        const codigo = lineas.filter((l) => !/^\s*(?:\/\/|\*)|^export (?:async )?function /.test(l)).join("\n");
        return [nombre, codigo.match(expresion)?.length ?? 0] as const;
      })
      .filter(([, veces]) => veces > 0),
  );

describe("los archivos se anotan antes de subirlos", () => {
  it("REQ-PLA-003: los puntos y los pasivos de la línea de base van por `guardarConArchivos`", () => {
    expect(contar(/\bguardarConArchivos\(/g)).toEqual({ "pasivos.ts": 1, "puntos.ts": 1 });
  });

  it("REQ-PLA-003: los que todavía suben sin anotar son estos y ninguno más", () => {
    // Un alta nueva con archivos no se suma acá: va por `guardarConArchivos`. Al pasar una de estas, se saca.
    expect(contar(SUBE)).toEqual({
      "accionesCorrectivas.ts": 1,
      "comun.ts": 1, // subirDocumento
      "comunicaciones.ts": 1, // subirFotosDeComunicacion
      "envios.ts": 1, // el único que sube lo anotado
      "evidencias.ts": 1, // subirEvidencias
      "gestionSocial.ts": 1,
      "incidentes.ts": 2, // la medida de contención y el aviso de derrame
      "inspecciones.ts": 1,
      "legajos.ts": 1,
      "licencias.ts": 1,
      "pasivosDetectados.ts": 1, // la comunicación a la AC
      "pedidos.ts": 1,
      "presentaciones.ts": 1, // subirAcuse
      "remediaciones.ts": 2, // la foto y el documento del cierre
      "residuos.ts": 1,
      "sgas.ts": 2, // la versión y su acuse
      "versiones.ts": 1, // el acuse de la línea de base
    });
  });
});
