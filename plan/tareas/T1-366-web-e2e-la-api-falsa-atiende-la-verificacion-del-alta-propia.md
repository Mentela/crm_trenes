---
id: T1-366
titulo: Web: la API falsa de los e2e atiende la verificación del alta propia y el journey del alta que falló sin respuesta
etapa: 1
modulo: apps/web
estado: hecha
depende: [T1-327]
requisitos: [REQ-SUC-001]
requiere_humano: false
---

## Objetivo

Seguimiento de la PR #391 ([T1-327](T1-327-sucesos-aviso-nuevo-alta-sin-confirmar-ahora-con-nombre-reintento-tras-409-y-un-solo-anuncio.md)), 2026-12-21. La pantalla del aviso nuevo, cuando el alta falla sin respuesta (5xx o sin red), verifica si llegó con `POST /api/sucesos/altas-propias/verificacion` antes de reenviar. La API falsa de los e2e (`apps/web/e2e/api-sucesos-falsa.ts`) no atiende esa ruta, así que el journey no tiene e2e: solo tests de componente en `modulos/sucesos`.

## Criterio de aceptación

- `apps/web/e2e/api-sucesos-falsa.ts` atiende `POST /api/sucesos/altas-propias/verificacion` con el contrato de `modulos/sucesos` (`{ alta, transcurridoMs }` y la lista de altas encontradas), validando el cuerpo con `esquema-del-aviso-de-prueba.ts`.
- `apps/web/e2e/esquema-del-aviso-de-prueba.ts` suma la copia de `altaPorVerificar` (el cuerpo de la verificación, con los mismos topes que `datosDeSuceso`), exportada junto a `ESQUEMA_DEL_ALTA` y `ESQUEMA_DE_LA_LECTURA`.
- `apps/web/src/onceDatosDePrueba.test.ts` compara esa copia con la ruta real de `crearPluginDeSucesos` (`POST /sucesos/altas-propias/verificacion`), como ya hace con el esquema del alta: los mismos cuerpos válidos e inválidos dan el mismo resultado en las dos.
- La API falsa puede simular que un alta se guardó y la respuesta se perdió (503 después de guardar) y que no se guardó (503 sin guardar).
- `apps/web/e2e/sucesos.spec.ts` suma dos e2e con `REQ-SUC-001` en el título:
  - el alta da 503 pero quedó guardada: «Verificar y reenviar» muestra el resultado sin registrar otra, y la API falsa tiene una sola alta;
  - el alta da 503 y no se guardó: el reenvío la registra una vez.
- Ninguno usa esperas por tiempo; se verifica el foco y el anuncio del resultado. `pnpm verificar` y `pnpm --filter @crm/web e2e` en verde.

## Fuentes

- PR #391 ([T1-327](T1-327-sucesos-aviso-nuevo-alta-sin-confirmar-ahora-con-nombre-reintento-tras-409-y-un-solo-anuncio.md)), Notas (viñeta «e2e»); `modulos/sucesos/src/http/esquemasDeSucesos.ts` (`altaPorVerificar`).

## Notas

- Creada el 2026-12-21 por [T1-364](T1-364-plan-seguimientos-de-la-384-la-391-la-398-y-el-hook-de-merge.md).
- Automática: solo agrega cobertura en `apps/web/e2e`, sin cambiar el producto. Si al tomarla la ruta tiene otro nombre en `desarrollo`, vale la que haya.
- **Hecha el 2026-12-22 (agente, rama `tarea/T1-366`).** Plan seguido: (a) los casos de comparación con la ruta real y los dos e2e, en rojo; (b) la copia del esquema y la ruta en la API falsa; (c) `pnpm verificar` y los e2e.
  - **API falsa.** `POST /sucesos/altas-propias/verificacion` aplica la regla de `buscarAltaPropia`: solo las altas que hizo la persona de la sesión (no las que carga el test con `cargarSuceso`), con todo el contenido normalizado como al guardarlo, dentro del transcurrido más el margen de 2 minutos. `fallarLaProximaAlta("guardada" | "sin-guardar")` simula el 503 de una sola alta. La verificación no cuenta en `escrituras`. El título del 403 de la CNRT pasa a ser el de la real («Acción no permitida»); ningún test lo miraba.
  - **Comparación con la real** (`onceDatosDePrueba.test.ts`): además de los esquemas y los mismos 400, compara contra PostgreSQL qué altas encuentra cada una (contenido equivalente, un dato distinto, la ventana de tiempo, el 422 y el 403).
  - **No replica** la validación de la clasificación (tampoco lo hacía el alta falsa) ni las correcciones posteriores de las personas del suceso: la web no tiene cómo hacerlas en los e2e.
  - **Carreras de e2e que ya estaban.** Con la máquina cargada, `pnpm --filter @crm/web e2e` fallaba en `comandos`, `cuenta`, `shell` y en el REQ-SUC-024 de `sucesos`; los de `comandos`, `cuenta` y `sucesos` se reprodujeron en `desarrollo` sin este cambio. Causas: el atajo de teclado se apretaba antes de que el shell estuviera montado, y axe medía el contraste a mitad de la transición del tema. Se agregaron esperas por estado en la preparación (`abrir` y `pantallaLista` en `comandos.spec.ts`; `sinAnimaciones`, que pasa de `tactil.spec.ts` a `e2e/animaciones.ts`), sin cambiar títulos ni asserts existentes y sin esperas por tiempo.
  - **Revisión:** la sesión no tenía subagentes, así que la revisión del diff la hizo el mismo agente con el rol de `revisor-codigo`; no hubo revisión independiente.
