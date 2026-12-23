---
id: T1-385
titulo: API: en producción no arranca sobre una base sin la marca de producción
etapa: 1
modulo: apps/api
estado: lista
depende: [T1-375]
requisitos: []
requiere_humano: true
---

## Objetivo

El comando de datos de prueba ([T1-375](T1-375-datos-de-prueba-paquete-y-carga-de-la-red-y-los-sucesos.md)) se niega a cargar en una base con la marca `entorno=produccion`. Pero nada comprueba que esa marca exista. Si el despliegue no la crea antes de migrar, una base de producción recién creada, vista por un túnel, no se distingue de una local, y podrían quedar accidentes falsos en la auditoría que lee la CNRT. Tampoco hay nada que impida abrir producción sobre una base con datos de prueba.

## Criterio de aceptación

- Con `NODE_ENV=production`, antes de escuchar, la API lee la marca: la tabla `datos_de_prueba.marca` que define `apps/datos-de-prueba/src/base.ts` (una sola fila; `entorno` es `pruebas` o `produccion`).
- No arranca, y sale con un error que dice qué falta sin mostrar credenciales, si: la marca no está; dice `pruebas`; o no se la puede leer. Un test por caso, con el proceso real, como los de `arranque.test.ts`.
- Con `entorno=produccion` arranca igual que hoy.
- Fuera de producción no la mira: ni la exige ni avisa.
- La lee con la credencial de la aplicación (`crm_app`). Los permisos que necesita (`USAGE` del esquema y `SELECT` de la tabla) los da quien crea la marca: el mensaje de error lo dice.
- La API no depende de `@crm/datos-de-prueba` (hay un test que lo prohíbe): la consulta se escribe acá.
- **No choca con el modo degradado del STC:** una falla de la marca frena el arranque; una del STC, no ([ADR 0019](../../docs/adr/0019-modo-degradado-del-stc-en-el-arranque.md)).
- `docs/arquitectura.md` o el README de la API dice qué SQL crea la marca y cuándo: antes de la primera migración.
- Los tests que hoy arrancan en modo producción crean la marca en su base; ningún assert se afloja. `pnpm verificar` en verde.

## Notas

- **Sensible, prioridad alta:** cambia el arranque de la API, y sin la marca producción no abre.
- Crear la marca en el despliegue es de Lorenzo (`infra/`): [handoff](../handoff-cierre.md), sección c. **Tiene que estar antes de desplegar esta tarea.**
- El worker tiene el mismo hueco: [T1-386](T1-386-worker-en-produccion-no-arranca-sobre-una-base-sin-la-marca-de-produccion.md).
