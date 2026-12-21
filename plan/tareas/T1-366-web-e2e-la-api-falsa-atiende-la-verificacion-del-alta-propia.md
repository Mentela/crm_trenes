---
id: T1-366
titulo: Web: la API falsa de los e2e atiende la verificación del alta propia y el journey del alta que falló sin respuesta
etapa: 1
modulo: apps/web
estado: lista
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
