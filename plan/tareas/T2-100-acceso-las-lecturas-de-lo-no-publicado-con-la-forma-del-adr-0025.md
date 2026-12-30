---
id: T2-100
titulo: Acceso: las lecturas de lo no publicado en criterios, procedimiento y convenio modelo se registran como fija el ADR 0025
etapa: 2
modulo: modulos/acceso
estado: lista
depende: [T2-07, T2-95]
requisitos: [REQ-ACC-018, REQ-ACC-019]
requiere_humano: true
---

## Objetivo

[T2-07](T2-07-acceso-criterios-y-publicacion.md) (PR #631) registra quién lee un borrador de los criterios con `auditarConsulta`. El [ADR 0025](../../docs/adr/0025-lectura-de-las-consultas-de-informacion-no-publicada.md) fijó otra forma, igual para todos los módulos. Hay que pasarlas a `auditarConsultaNoPublicada` ([T2-95](T2-95-auditoria-leer-las-consultas-de-varios-modulos.md)) para que el informe de accesos las encuentre.

Las lecturas permitidas de un borrador del procedimiento o del convenio modelo hoy no dejan ningún registro (`leerVersion` y `listarVersiones`, `modulos/acceso/src/aplicacion/versiones.ts`). El ADR pide registrar toda entrega de algo no publicado, a quien sea.

## Criterio de aceptación

- **Criterios.** Cada lectura de un borrador, y cada intento rechazado, se registra con `auditarConsultaNoPublicada`: un registro por pedido, tipo `criterios`, `ramales` y `periodo` en `null`, `version` con su número y `publicacionId` en `null` (tests REQ-ACC-019, por ruta: por id y listado de `/acceso/criterios-de-asignacion`).
- **Procedimiento y convenio modelo.** Cada lectura permitida de un borrador o de una versión presentada que todavía no rige, por id y en el listado, se registra igual, con tipo `procedimiento` o `convenio-modelo` y `publicacionId` en `null`. También la de una observada o rechazada que nunca rigió. Si no se pudo registrar, 503 sin el dato (tests REQ-ACC-019, por ruta: por id y listado de cada documento). El listado hace un solo registro y su página más grande entra en él (test).
- Leer la vigente, o una que ya rigió y fue reemplazada, sigue como hoy para el concesionario, sin registro (test).
- En los criterios, si no se pudo registrar, un rechazo da el mismo 404 y una entrega da 503 (tests con la cabeza tomada). El 404 es igual para un id que existe y uno que no.
- El `publicacionId` de una versión publicada es su propio id (test).
- Pedir `estado=borrador` sin permiso deja de registrarse, porque no nombra un dato: contesta como hoy (test).
- Ninguna lectura de los criterios usa más `auditarConsulta`. Lo ya registrado no se cambia.
- La versión vigente la siguen leyendo todos a la vez (test REQ-ACC-018).
- Tests vistos en rojo antes. Los asserts existentes no se aflojan. `pnpm verificar` en verde. Los que exigen la forma anterior del registro se listan con el assert de antes y el de después.

## Fuentes

- Contrato 7.2.10.1 y 7.2.10.2; REQ-ACC-018 y REQ-ACC-019; ADR 0025, secciones 1 y 3

## Notas

- **Sensible, prioridad alta.** Al cerrarla lleva la sección «Para la revisión final»: prueba que un vinculado no leyó un borrador antes de su publicación.
- Creada por [T2-99](T2-99-plan-ajustar-las-tareas-por-el-adr-0025.md): T2-07 se escribió antes que el ADR y su PR sigue abierta. **Va antes de producción,** y antes de que un vinculado real tenga acceso.
- La regla de quién es vinculado, qué se registra cuando lee la versión vigente y el rechazo de un borrador del procedimiento o del convenio modelo son de [T2-92](T2-92-acceso-prioridad-alta-empresas-y-usuarios-vinculados.md), que espera a esta.
