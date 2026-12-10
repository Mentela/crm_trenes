// T1-247: la página con la que `reloj-compacto.mjs` mide el reloj compacto en Chromium, Firefox y WebKit. Es la
// misma que midió T1-215 en Chromium: `tokens.css`, `base.css` y `reloj.css` del sistema y cuatro relojes compactos
// en una lista de 560 px, renderizados con el componente real (no una copia del marcado).
import { readFileSync } from "node:fs";
import path from "node:path";
import { renderToStaticMarkup } from "react-dom/server";
import { RelojDePlazo } from "../src/componentes/RelojDePlazo.tsx";

const leer = (...partes: string[]) => readFileSync(path.join(import.meta.dirname, "..", "src", ...partes), "utf8");

const HORA = 3_600_000;
const MINUTO = 60_000;
const inicio = new Date("2026-12-14T12:00:00Z");
const vence = new Date("2026-12-15T12:00:00Z");
const ms = (d: Date, delta: number) => new Date(d.getTime() + delta);

/** Los cuatro relojes de T1-215: uno por cada forma de la cifra compacta. */
export const RELOJES = [
  {
    nombre: "Hecho relevante a la CNRT",
    cifra: "2 h 15 min",
    props: { ahora: ms(vence, -(2 * HORA + 15 * MINUTO)) },
  },
  {
    nombre: "Informe preliminar del suceso",
    cifra: "23 h 59 min",
    props: { cumplido: ms(vence, 23 * HORA + 59 * MINUTO), ahora: ms(vence, 30 * HORA) },
  },
  {
    nombre: "Boletín de vía publicado",
    cifra: "1 d 4 h",
    props: { ahora: ms(vence, 28 * HORA) },
  },
  {
    // 15/12 07:00 UTC son las 04:00 de la hora oficial argentina.
    nombre: "Aviso a la autoridad de aplicación",
    cifra: "15/12 04:00",
    props: { cumplido: new Date("2026-12-15T07:00:00Z"), ahora: ms(vence, 30 * HORA) },
  },
] as const;

export type Tema = "claro" | "oscuro";
export type Texto = "normal" | "200";

/**
 * El texto al 200 % (WCAG 2.2, 1.4.4): cada token `--texto-*` de `tokens.css` en px, duplicado. Los que son
 * `var(...)` no se tocan: siguen al token duplicado del que dependen.
 */
export function textoAl200(): string {
  const tokens = leer("estilo", "tokens.css");
  const vistos = new Map<string, number>();
  for (const [, nombre, px] of tokens.matchAll(/(--texto-[\w-]+):\s*([\d.]+)px;/g)) {
    if (nombre && px && !vistos.has(nombre)) vistos.set(nombre, Number(px) * 2);
  }
  const lineas = [...vistos].map(([nombre, px]) => `  ${nombre}: ${px}px;`);
  return `:root {\n${lineas.join("\n")}\n}`;
}

const LISTA = `.lista-de-relojes {
  max-width: 560px;
  margin: 24px auto;
  padding: 0 16px;
  background: var(--superficie);
}`;

/** El documento HTML completo, con los estilos en línea: el script lo carga con `page.setContent`. */
export function paginaDeMedicion({ tema, texto }: { tema: Tema; texto: Texto }): string {
  const estilos = [
    leer("estilo", "tokens.css"),
    leer("estilo", "base.css"),
    leer("componentes", "reloj.css"),
    LISTA,
    texto === "200" ? textoAl200() : "",
  ];
  const relojes = renderToStaticMarkup(
    <main className="lista-de-relojes" aria-label="Relojes compactos">
      {RELOJES.map((r) => (
        <RelojDePlazo
          key={r.nombre}
          nombre={r.nombre}
          norma="Contrato 24.3.1"
          inicio={inicio}
          vence={vence}
          compacto
          {...r.props}
        />
      ))}
    </main>,
  );
  const atributoTema = tema === "oscuro" ? ' data-tema="oscuro"' : "";
  return `<!doctype html>
<html lang="es-AR"${atributoTema}>
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Medición del reloj compacto</title>
${estilos.map((css) => `<style>\n${css}\n</style>`).join("\n")}
</head>
<body>
${relojes}
</body>
</html>`;
}
