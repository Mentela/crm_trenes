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
- **Lógica pura de presentación** (`src/logica/`): hora oficial (`horaOficial`, `fechaHoraOficialCorta`), plazos (`estadoDePlazo`, `formatearDuracion`; «por vencer» desde el `avisoDesde` del módulo si viene, acotado al plazo, o en el último cuarto; `RelojDePlazo` lo dice en palabras junto a la leyenda, no solo con el color de la cinta) y comparación de textos sin tildes (`coincide`).
- **Cliente HTTP** (`src/http.ts`): `pedir` adjunta el token de la sesión conectada solo a rutas del mismo origen bajo `/api/`; ante un 401 renueva una vez y, si no puede, da la sesión por vencida; ante el 403 `rol-reservado-no-habilitado` avisa sin tocar la sesión (ver «Contrato del 403 de rol reservado no habilitado»). `ErrorDeApi` para los errores de la API.
- **Sesión de lectura** (`src/sesion/`): el tipo `UsuarioWeb`, `ROLES_WEB`, `puedeEscribir`, `<ProveedorSesion>` con `useUsuario` y `useAlcancePermitido`, la guarda `<Escritura>` y `exigirEscritura` para las rutas de escritura. Cómo se arma el usuario a partir de los claims de Keycloak (`usuarioDesdeToken`, `alcanceDesdeToken`) queda en `apps/web`, que es quien le pasa a `<ProveedorSesion>` una `FuenteDeSesion`.
- **Alcance** (`src/alcance/`): la línea › ramal elegida (`<ProveedorAlcance>`, `useAlcance`), que solo ofrece lo que permite el login y recuerda lo último elegido por usuario. Es **solo un filtro de vista**: la API autoriza siempre con el token.
- **Descriptor de página** (`src/pagina.ts`): ver abajo.
- **Cola de escritura sin conexión** (`src/sinConexion/`, ADR 0005, T1-57): ver abajo.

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

## Cola de escritura sin conexión

Las pantallas de campo (PWA) guardan en IndexedDB lo que capturan sin señal y lo envían, en orden, al volver la conexión.

```ts
import { crearColaSinConexion, enviarOEncolar, useColaSinConexion, useUsuario } from "@crm/ui";

export const cola = crearColaSinConexion(); // una por app; la crea y la comparte la web

const punto = {
  ruta: "/api/ambiente/puntos",
  metodo: "POST",
  cuerpo: { ramal: "C3", km: 12.4 },
  descripcion: "Punto relevado en C3 km 12,4",
  sinConexion: true, // opt-in: sin esta marca no se encola
} as const;
const usuario = useUsuario(); // en el componente: la cola guarda quién capturó
const resultado = await enviarOEncolar(punto, { cola, usuario }); // { estado: "enviado", respuesta } | { estado: "encolado", entrada }
const { pendientes, rechazados } = useColaSinConexion(cola); // solo lo del usuario de la sesión
```

- **Opt-in:** solo se encola un descriptor con `sinConexion: true`; sin la marca, `encolar` falla con `ErrorDeCola` y `enviarOEncolar` sin conexión falla con `ErrorSinConexion`. **Ningún formulario con datos reservados** (testigos, víctimas, legajos de salud; Ley 25.326) lo declara: esos datos no quedan en el teléfono. Lo controla la revisión.
- **Sin token:** la cola guarda ruta, método, cuerpo (JSON), descripción y quién capturó; nunca encabezados. El token lo adjunta `pedir` al enviar.
- **Atada a quien capturó:** cada entrada guarda el `sub` (`UsuarioWeb.id`) y la empresa. Solo se envía y solo se ve con esa misma sesión; para otro usuario del mismo teléfono queda retenida. Si la sesión cambia en medio de un envío, se detiene.
- **Idempotencia:** cada pedido lleva `Idempotency-Key` con su clave, la misma en cada reintento (y la del envío que se cortó, si `enviarOEncolar` lo encola tras un corte).
- **Reintentos:** `escucharReconexion({ cola, usuario, alCambiarSesion })` envía al arrancar con conexión, en cada evento `online` y, con `alCambiarSesion` (el `suscribir` de la sesión), cuando entra alguien, para que lo retenido salga apenas vuelve quien lo capturó. Un 2xx sale de la cola; un 4xx es un **rechazo definitivo**: queda visible con el motivo del problem+json y no frena al resto; red caída, 5xx, 408, 425, 429, sesión vencida (401 tras renovar) o el 403 `rol-reservado-no-habilitado` detienen el envío sin alterar el orden (`detenido`: `sin-conexion`, `servidor`, `sesion-vencida`, `rol-reservado-no-habilitado`).
- **Cierre de sesión a propósito:** `prepararCierreDeSesion(cola, usuario, confirmar)` pregunta con la cantidad de pendientes y, si confirma, los borra; si no, devuelve `false` y la web no cierra. Una sesión que vence sola no borra nada.

## Contrato del 403 de rol reservado no habilitado

Lo fija este consumidor (T1-113, por analogía con el [ADR 0012](../../docs/adr/0012-contrato-de-eventos-y-designaciones.md) §1) y lo cumple el verificador de identidad (T1-112). Decisión del 2026-11-30 en `plan/decisiones.md`.

| Qué | Valor |
| --- | --- |
| Cuándo | El token es válido (firma, emisor, audiencia, `typ` y claims ya verificados) pero trae un rol reservado que no corresponde: otra empresa, sin empresa concesionaria configurada o combinado con un rol que no lo admite. Un token inválido sigue siendo 401 `no-autenticado`. |
| Estado HTTP | **403** (RFC 9110: autenticado sin permiso), nunca 401: no es una sesión vencida. |
| Cuerpo | `application/problem+json` (RFC 9457) con `codigo: "rol-reservado-no-habilitado"` en la raíz (`CODIGO_ROL_RESERVADO_NO_HABILITADO`). `title` y `detail` son libres. |
| Cliente HTTP | `crearClienteHttp` lo reconoce (`esRolReservadoNoHabilitado`, que lee una copia del cuerpo) solo en rutas de la API pedidas con token; llama a `SesionDelCliente.alRolNoHabilitado()` (opcional), no renueva el token, no llama a `alVencer` y devuelve el 403 con el cuerpo intacto. Un 403 con otro código, o sin cuerpo JSON, sigue como cualquier 403. |
| Cola sin conexión | Lo trata como detención, no como rechazo: la entrada sigue `pendiente` (cuenta el intento), el envío para con `detenido: "rol-reservado-no-habilitado"` y lo que sigue queda en orden. Un 403 con otro código es un rechazo definitivo. |
| Web | `apps/web` conecta `alRolNoHabilitado` y muestra un aviso propio («Tu usuario tiene un rol que no corresponde a tu empresa: pedí que revisen tu asignación de roles») sin reiniciar la sesión (T1-109). Cada pantalla traduce el motivo de detención de la cola (ambiente: T1-114). |

## Dependencias

`react`, `react-dom` y `@tanstack/react-query` son `peerDependencies` con la misma versión que `apps/web` (los contextos solo funcionan con una sola instancia de React); `src/paquete.test.ts` lo verifica. `lucide-react` (íconos de los componentes) es dependencia directa.

## Pruebas

Vitest desde la raíz. Los tests de componentes llevan `// @vitest-environment jsdom`. Entra en la cobertura por archivo de la plataforma (80/80/80/75).

## Pendiente

- `apps/web` todavía usa sus propias copias: pasarlo a `@crm/ui` y borrarlas es T0-39.
- La web todavía no monta la cola: crearla una vez, `escucharReconexion` en el arranque, `prepararCierreDeSesion` con un diálogo en «Cerrar sesión» y la lista de pendientes y rechazos (T1-68 o una tarea de `apps/web`).
- La API todavía no deduplica por `Idempotency-Key`: hasta que lo haga, un pedido cuya respuesta se perdió puede registrarse dos veces.
