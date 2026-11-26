# @crm/ui

Design system «Informe de gestión» y piezas de cliente que comparten las pantallas de los módulos (`modulos/<m>/src/web`) y el shell de `apps/web`. Lo decide el [ADR 0010](../../docs/adr/0010-interfaz-de-los-modulos.md); el contexto de diseño sigue siendo `apps/web/DESIGN.md` y `apps/web/PRODUCT.md`.

Sin esquema de base. No importa `apps/*` ni `modulos/*` (lo controla `pnpm limites`) ni conoce Keycloak: ningún archivo de `src/` importa `oidc-client-ts` (lo controla `src/paquete.test.ts`).

## Entradas

| Entrada | Archivo | Quién la importa | Qué tiene |
| --- | --- | --- | --- |
| `@crm/ui` | `src/index.ts` | las pantallas de los módulos y `apps/web` | estilo, componentes, lógica de presentación, `pedir`, contextos de lectura, descriptor de página |
| `@crm/ui/sesion` | `src/sesion.ts` | **solo `apps/web`** | `conectarSesion`, `crearClienteHttp`, `esRutaDeLaApi` y el tipo `SesionDelCliente` (con `token()`) |

La entrada pública nunca expone el token. Mientras `limites` no controle quién importa `@crm/ui/sesion`, lo controla la revisión.

## Qué hay

- **Estilo** (`src/estilo/`): `tokens.css` (colores, tipografía, espaciado, alturas táctiles, tema oscuro) y `base.css` (el documento). `src/index.ts` los importa, así que importar cualquier cosa de `@crm/ui` deja el sistema cargado. `reglas.ts` y `tokens.test.ts`: ningún archivo del paquete usa colores, tamaños ni duraciones fuera de los tokens. Las fuentes (Geist) las carga `apps/web`.
- **Componentes** (`src/componentes/`): `Boton`, `Campo`, `Tabla`, `Panel`, `Insignia`, `RelojDePlazo`, los estados `Cargando`, `EstadoVacio`, `EstadoError`, `Esqueleto`, y los hooks `useAhora` y `useVueltaDeCache`. Cada uno importa su hoja de estilo.
- **Avisos** (`src/avisos/`): los toasts (`avisar`, `cerrarAviso`, `limpiarAvisos`, `useAvisos`) y la región `<Avisos />` que monta el shell una sola vez.
- **Lógica pura de presentación** (`src/logica/`): hora oficial (`horaOficial`, `fechaHoraOficialCorta`), plazos (`estadoDePlazo`, `formatearDuracion`) y comparación de textos sin tildes (`coincide`).
- **Cliente HTTP** (`src/http.ts`): `pedir` adjunta el token de la sesión conectada solo a rutas del mismo origen bajo `/api/`; ante un 401 renueva una vez y, si no puede, da la sesión por vencida. `ErrorDeApi` para los errores de la API.
- **Sesión de lectura** (`src/sesion/`): el tipo `UsuarioWeb`, `ROLES_WEB`, `puedeEscribir`, `<ProveedorSesion>` con `useUsuario` y `useAlcancePermitido`, la guarda `<Escritura>` y `exigirEscritura` para las rutas de escritura. Cómo se arma el usuario a partir de los claims de Keycloak (`usuarioDesdeToken`, `alcanceDesdeToken`) queda en `apps/web`, que es quien le pasa a `<ProveedorSesion>` una `FuenteDeSesion`.
- **Alcance** (`src/alcance/`): la línea › ramal elegida (`<ProveedorAlcance>`, `useAlcance`), que solo ofrece lo que permite el login y recuerda lo último elegido por usuario. Es **solo un filtro de vista**: la API autoriza siempre con el token.
- **Descriptor de página** (`src/pagina.ts`): ver abajo.

## Cómo exporta sus páginas un módulo

```ts
// modulos/sucesos/src/web/index.ts
import { definirPaginas } from "@crm/ui";

export const paginas = definirPaginas([
  { ruta: "/", miga: "Sucesos", ancho: "completo", permiso: "leer", componente: () => import("./Listado.tsx") },
  { ruta: "/nuevo", miga: "Nuevo suceso", ancho: "lectura", permiso: "escribir", componente: () => import("./Alta.tsx") },
  { ruta: "/$id", miga: (p) => p.id, ancho: "lectura", permiso: "leer", componente: () => import("./Ficha.tsx") },
]);
```

- `ruta` es relativa al módulo: `apps/web` la monta bajo `/modulos/<slug>`. Empieza con `/`, sin barra final, con segmentos en minúsculas y guiones o `$parámetros`. `definirPaginas` rechaza rutas mal formadas, repetidas o sin tramo de migas.
- `componente` carga diferido un módulo con el componente como export por defecto. El componente recibe `params` (los parámetros de la ruta) y no importa el router.
- `permiso: "escribir"`: la CNRT no ve la página (técnico 10.2); `puedeVerPagina` y `exigirEscritura` lo deciden en la interfaz y la API vuelve a autorizar cada pedido.

## Dependencias

`react`, `react-dom` y `@tanstack/react-query` son `peerDependencies` con la misma versión que `apps/web` (los contextos solo funcionan con una sola instancia de React); `src/paquete.test.ts` lo verifica. `lucide-react` (íconos de los componentes) es dependencia directa.

## Pruebas

Vitest desde la raíz. Los tests de componentes llevan `// @vitest-environment jsdom`. Entra en la cobertura por archivo de la plataforma (80/80/80/75).

## Pendiente

- `apps/web` todavía usa sus propias copias: pasarlo a `@crm/ui` y borrarlas es T0-39.
- La cola de escritura sin conexión de la PWA (ADR 0005) vendrá más adelante.
