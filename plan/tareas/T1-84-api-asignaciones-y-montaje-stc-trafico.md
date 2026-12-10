---
id: T1-84
titulo: API: inyectar AsignacionesDeRed en identidad y montar STC y tráfico con el control de arranque
etapa: 1
modulo: apps/api
estado: hecha
depende: [T1-06, T1-61, T1-81, T1-82, T1-83, T1-92, T1-93, T1-121]
requisitos: [REQ-RED-006, REQ-STC-002]
requiere_humano: true
---

## Objetivo

Completar la composición de `apps/api` con lo que requiere a una persona: inyectar la implementación de red ferroviaria (T1-06) en el plugin de identidad (T1-83) y montar STC y tráfico, con el arranque que falla si la configuración del STC no sirve para producción.

## Criterio de aceptación

- Un subcontratista de ramal ve solo sus ramales en los listados (test de integración con un responsable registrado en red ferroviaria); si la consulta falla, no ve nada.
- En producción, la API no arranca si una línea tiene el simulador o una licencia vencida, con un mensaje que dice cuál.
- Los plugins de STC y tráfico quedan montados con `config.permiso` en cada ruta.
- Pasa REQ-RED-006 a `Estado: hecho` (es la última tarea del grafo que lo cubre; antes: T1-06, T1-83), con al menos un test que lo nombra en el título.
- Deja REQ-STC-002 en `Estado: en-curso`, con sus tests nombrándolo: lo pasa a `hecho` T1-85.

## Fuentes

- [ADR 0009](../../docs/adr/0009-modulo-red-y-consultas-entre-modulos.md) §2 y §4
- [plan/requisitos/STC.md](../requisitos/STC.md)
- `apps/api/src/composicion.ts` (T1-60)

## Notas

- Creada por T0-30 (planificación de la etapa 1). `requiere_humano: true`: es una hoja del grafo (ninguna tarea automática depende de ella) y va después de las tareas automáticas de su módulo.
- Ajustada por la sesión de revisión el 2026-11-28: depende también de T1-92 y T1-93 (seguimientos de las PR #74 y #70), para montar tráfico y el control del arranque sobre lo corregido.
- Hecha el 2026-12-10 (sesión autónoma). Plan seguido: (1) tests de integración de las asignaciones de red con un listado real; (2) `componerAsignacionesDeRed` en `composicion.ts` y opción `asignacionesDeRed` en `crearApp` e `iniciarApi`; (3) STC y tráfico en `registro.ts`; (4) control del arranque en producción (`controlarArranqueDelStc` + `ConfiguracionDelStcNoPermiteArrancar`, opción `controlDeProduccion` de `iniciarApi`); (5) `servidor.ts` cablea las tres cosas.
- Asignaciones (REQ-RED-006, ADR 0009 §4): `componerAsignacionesDeRed({ pool, configuracion, reloj? })` adapta `crearAsignacionesDeRed()` de `@crm/red-ferroviaria/consultas` al puerto de `@crm/identidad`. La red cuenta por fecha civil y el plugin pasa un instante: se convierte al día de la Argentina (`fechaCivilEnLaArgentina`). La empresa concesionaria (responsable por defecto) sale de `CONCESION_EMPRESA`. Tests: `apps/api/src/asignacionesDeRed.test.ts` (inventario de bienes filtrado por ramal con crm_app; consulta caída → no ve nada; borde de medianoche argentina) y el proceso real en `arranque.test.ts`.
- STC y tráfico montados en `registro.ts` (prefijos `/stc` y `/trafico`), con `config.permiso` de su módulo en cada ruta (tests en `composicion.test.ts`). STC recibe `{ db, concesion }`; tráfico, `{ db, almacen, reloj }`.
- Control del arranque (REQ-STC-002): solo en producción, con la base al día y antes de escuchar; usa `evaluarConfiguracionDeArranque` de `@crm/stc/arranque` para la empresa concesionaria y las tres líneas, y el mensaje nombra cada línea que falla. REQ-STC-002 queda `en-curso` (lo cierra T1-85).
- Para la persona que revisa: (a) la regla del módulo también frena el arranque con una línea **sin** sistema conectado (`sin-sistema`), así que el primer despliegue en producción necesita la configuración del STC cargada antes (por ejemplo, con una API de desarrollo contra esa base o una migración de datos): conviene decidir cómo se carga. (b) En `modulos/stc/src/dominio/arranque.ts` el detalle dice «La contrato …» cuando el instrumento es un contrato (concordancia de género): es de otro módulo, queda para una tarea de STC. (c) `pnpm-lock.yaml` cambia solo por las dependencias nuevas de `apps/api` (`@crm/stc`, `@crm/trafico`).
- Revisión de la PR #269 (2026-12-10): el mensaje de `ConfiguracionDelStcNoPermiteArrancar` ya no manda a cargar o renovar por `/stc/sistemas-conectados` (con el control fallando la API no escucha, ni /stc tampoco); ahora lo dice y pide intervención de una persona (test «REQ-STC-002: el error no manda a corregir por /stc…» en `arranque.test.ts`). Queda para decidir con un ADR la vía de recuperación de una producción bloqueada (licencia vencida al reiniciar o primer despliegue `sin-sistema`): modo degradado con solo /salud y /stc, o un comando de despliegue con la credencial del migrador que cargue o renueve el sistema conectado; y si `sin-sistema` debe bloquear antes de la toma de posesión.
