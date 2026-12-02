---
id: T1-37
titulo: Sucesos: pantalla del detalle del suceso
etapa: 1
modulo: modulos/sucesos
estado: hecha
depende: [T1-25, T1-26, T1-27, T1-28, T1-29, T1-32]
requisitos: []
requiere_humano: false
---

## Objetivo

Detalle del suceso con sus relojes, avisos, normalización y convenio de pasajeros, migrado de la demo sobre `@crm/ui`.

## Criterio de aceptación

- Usa los componentes, tokens y el cliente `pedir` de `@crm/ui` (nunca `apps/web`); se diseña y pule con la skill `impeccable` y `/delta4c-dev:ui`, con `apps/web/PRODUCT.md` y `apps/web/DESIGN.md` como contexto.
- Tests de componentes (`// @vitest-environment jsdom`) que cubren cargando, vacío, error y éxito, el recorrido con teclado y los roles y nombres ARIA; funciona a 375 y 1280 px.
- Exporta sus páginas como descriptores (`DescriptorDePagina`: ruta, tramo del breadcrumb, ancho, permiso y componente diferido) desde `src/web/index.ts`. Montarlas en `apps/web` y el e2e son otra tarea.
- Los datos reservados no aparecen para ningún rol: la pantalla muestra solo cuántos hay (testigos, víctimas, descargos), con las rutas de conteos de T1-25 y T1-29, sin su contenido. Su lectura es T1-87.

## Fuentes

- [ADR 0010](../../docs/adr/0010-interfaz-de-los-modulos.md)
- C:/Users/loren/Proyectos/demo_trenes/web/src/paginas/DetalleSuceso.tsx
- C:/Users/loren/Proyectos/demo_trenes/web/src/componentes/Reloj.tsx

## Notas

- Creada por T0-30 (planificación de la etapa 1).
- Ajustada por la segunda revisión de la PR #40 (sesión principal): la pantalla no muestra datos reservados; su lectura queda en T1-87.
- Ajustada por la tercera revisión de la PR #40 (sesión principal): depende de T1-25 y T1-29, que dan los conteos.

### Plan (T1-37, sesión autónoma)

La demo (`demo_trenes/web/src/paginas/DetalleSuceso.tsx` y `componentes/Reloj.tsx`) no está en esta máquina: la pantalla se arma desde las rutas que ya existen y el design system de `@crm/ui` (`RelojDePlazo` es el reloj de la demo migrado en la etapa 0).

1. Modelo puro `src/web/detalle.ts` con su test: tipos de las respuestas, nombre y norma de cada reloj por tipo (el web no puede importar `dominio/relojes.ts`, que arrastra `@crm/nucleo`; un test compara contra `relojesDelSuceso`), orden de los relojes (el más comprometido primero), textos de estado, canal y demanda, y las filas de datos del suceso.
2. Pedidos en `src/web/api.ts`: lectura con `pedir` que devuelve `null` en un 404 de lo que todavía no existe (normalización, convenio) y el mensaje de error de lectura.
3. Test de componentes `src/web/DetalleDelSuceso.test.tsx` (jsdom) primero: cargando, error con reintento, suceso inexistente, éxito con relojes, avisos, normalización, convenio y conteos de reservados, secciones vacías, teclado y roles ARIA; que no pida ninguna ruta de contenido reservado.
4. Pantalla `src/web/DetalleDelSuceso.tsx` y estilos en `sucesos.css` (tokens de `@crm/ui`; una columna a 375 px, dos desde 1100 px).
5. Descriptor `/$id` en `src/web/index.ts` (lectura, permiso «leer»: la CNRT lo ve, técnico 10.2), con su test.

### Hecho (T1-37)

- Pantalla `src/web/DetalleDelSuceso.tsx` sobre `@crm/ui` (`Panel`, `RelojDePlazo`, `Tabla`, `Insignia`, `Cargando`, `EstadoError`, `EstadoVacio`, `pedir`): encabezado con estado, clasificación, ramal y km y hora; relojes con su norma, el más comprometido primero, con los descartados aparte; avisos derivados con su estado, los teléfonos de la jurisdicción (`tel:`) y la tabla de enviados; normalización (o estado vacío con el inicio de los trabajos); convenio de pasajeros con sus demandas; datos del suceso con los once y lo que falta; y los conteos de lo reservado (testigos, víctimas, lesiones, pedidos de informe y descargos) con las rutas `…/personas/cantidad` (T1-29) y `…/pedidos-de-informe/cantidad` (T1-25), sin su contenido. Cada sección carga, falla y se reintenta sola; con 401 o 403 no se ofrece reintentar. Estilos en `sucesos.css` con tokens: una columna en el teléfono y dos desde 1100 px.
- Modelo puro `src/web/detalle.ts` (tipos de las respuestas, nombre y norma de cada reloj, orden, textos y filas); `detalle.test.ts` lo compara con `relojesDelSuceso`, `CANALES` y `TIPOS_DE_CONTACTO` del dominio, que la web no puede importar (arrastran `@crm/nucleo`). `api.ts` suma `leer` y `leerSiExiste` (404 → `null`); `obtenerRamales` usa `leer`.
- Tests de componentes `src/web/DetalleDelSuceso.test.tsx` (jsdom): cargando, error con reintento por teclado, suceso inexistente, éxito por sección, secciones vacías, sección con error y sin permiso, recorrido con Tab y nombres ARIA, y que solo pide las seis rutas de lectura (ninguna de contenido reservado).
- Descriptor `/$id` («Detalle del suceso», lectura, permiso «leer»: la CNRT lo ve) en `paginasDelModulo` de `src/web/index.ts`. **No** se sumó a `paginas`, que es lo que `apps/web/src/modulos.ts` ya monta (T1-65): `apps/web/src/modulos.test.tsx` fija ese inventario en `["/nuevo"]` y sumarlo rompía un test fuera del módulo. Pendiente fuera del módulo (abrir tarea de `apps/web`, o sumarlo a T1-66): importar `paginasDelModulo` en `apps/web/src/modulos.ts`, actualizar el inventario de `modulos.test.tsx` y cubrir el detalle en el e2e a 375 y 1280 px con axe (con una respuesta del detalle en `apps/web/e2e/api-sucesos-falsa.ts`). Después, `paginas` y `paginasDelModulo` se pueden unificar.
- Sin e2e en esta tarea: el criterio lo deja para la tarea de montaje y `apps/web` está fuera del alcance. El responsive se cubre con el CSS (tokens, tablas con desplazamiento propio) y queda por verificar en ese e2e.
- Requisitos: la tarea no declara requisitos; los tests nombran REQ-SUC-001 a 006, 024, 029 y 033 por lo que muestran, sin cambiar su estado (REQ-SUC-024 sigue en curso: lo cierra T1-87).
- Revisión: hecha en esta sesión con los criterios de `revisor-codigo` y `revisor-ui` del plugin (la sesión no tiene herramienta para lanzar subagentes). Se corrigió: reintentar ofrecido ante 401/403, la norma del panel de avisos (contrato 7.6.1.1 y 7.6.1.2, la de REQ-SUC-003) y el choque con el inventario de `apps/web`.
- La demo citada en Fuentes (`C:/Users/loren/...`) no está en esta máquina; la pantalla se armó desde las rutas y el design system.
