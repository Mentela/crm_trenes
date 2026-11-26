import { describe, expect, it } from "vitest";
import { documentoAHtml } from "./html.ts";

describe("documentoAHtml", () => {
  it("previsualiza el mismo documento que va al PDF: encabezado, secciones, tablas y párrafos", () => {
    const html = documentoAHtml({
      titulo: "Parte diario de novedades",
      subtitulos: ["Gerencia de Línea Belgrano"],
      referencias: ["Formulario SO-PE-001/01"],
      bloques: [
        { tipo: "seccion", titulo: "Accidentes" },
        {
          tipo: "tabla",
          columnas: [
            { titulo: "Suceso", ancho: 1, mono: true },
            { titulo: "Tipología", ancho: 2 },
          ],
          filas: [["SUC-1", "Arrollamiento\nGrave"]],
          siVacia: "Sin novedades.",
        },
        { tipo: "seccion", titulo: "Incidentes" },
        { tipo: "tabla", columnas: [{ titulo: "Suceso", ancho: 1 }], filas: [], siVacia: "Sin novedades." },
        { tipo: "parrafo", texto: "Nota al pie", tenue: true },
        { tipo: "parrafo", texto: "Texto común" },
      ],
    });

    expect(html).toContain("<h1>Parte diario de novedades</h1>");
    expect(html).toContain("<p>Gerencia de Línea Belgrano</p>");
    expect(html).toContain('<p class="referencia">Formulario SO-PE-001/01</p>');
    expect(html).toContain("<h2>Accidentes</h2>");
    expect(html).toContain('<col style="width:33.333%">');
    expect(html).toContain("<th>Suceso</th><th>Tipología</th>");
    expect(html).toContain('<td class="mono">SUC-1</td><td>Arrollamiento<br>Grave</td>');
    expect(html).toContain('<p class="vacio">Sin novedades.</p>');
    expect(html).toContain('<p class="tenue">Nota al pie</p>');
    expect(html).toContain("<p>Texto común</p>");
  });

  it("escapa el texto de los datos: un dato nunca se interpreta como HTML", () => {
    const html = documentoAHtml({
      titulo: `<script>alert("x")</script>`,
      subtitulos: [],
      referencias: [],
      bloques: [{ tipo: "parrafo", texto: `a & b < c > d "e" 'f'` }],
    });

    expect(html).not.toContain("<script>");
    expect(html).toContain("&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt;");
    expect(html).toContain("a &amp; b &lt; c &gt; d &quot;e&quot; &#39;f&#39;");
  });
});
