---
id: T1-93
titulo: STC: renovación de la licencia cargada por adelantado con historial de instrumentos, y solo el concesionario configura el sistema conectado
etapa: 1
modulo: modulos/stc
estado: hecha
depende: [T1-81]
requisitos: [REQ-STC-002]
requiere_humano: true
---

## Objetivo

Cerrar lo que quedó de la revisión de la PR #70 (T1-81) antes de montar el control del arranque (T1-84): hoy hay una sola fila por línea, editada en el lugar, así que cargar la renovación de la licencia antes de que venza la actual traba el arranque; y cualquier rol que escribe puede configurar el sistema conectado de su empresa.

## Criterio de aceptación

- Los instrumentos (licencia o contrato) de cada sistema conectado quedan con historial: se puede cargar la renovación con vigencia futura sin tocar la vigente. `evaluarArranque` y los avisos toman el instrumento vigente a la fecha, y un cambio de sistema con `rige_desde` futuro no reemplaza al actual hasta esa fecha (tests REQ-STC-002, incluido el caso de la renovación cargada un mes antes del vencimiento).
- Los avisos a 90 y 30 días siguen saliendo para la licencia vigente aunque ya esté cargada la renovación; si la renovación ya rige desde el vencimiento, no se avisa (test REQ-STC-002).
- Si una licencia se ve por primera vez con 30 días o menos, se emite solo el aviso del umbral más chico (test).
- **Separación de funciones:** dar de alta o editar el sistema conectado y sus instrumentos exige, en el caso de uso, el rol `concesionario`; un operador o un subcontratista recibe 403 (test). El fixture del test que hoy da de alta con un operador se cambia a un usuario `concesionario` de otra empresa, para conservar lo que prueba (aislamiento entre empresas), y se anota en la PR.
- El test de la tarea programada del worker comprueba que emite un aviso con la hora del sistema y que una segunda corrida no suma nada.
- La base no deja cambiar `id`, `registrado_por`, `registrado_en` ni `conservar_hasta` de un registro (trigger y test).
- Deja REQ-STC-002 en `Estado: en-curso`, con sus tests nombrándolo: lo pasa a `hecho` T1-85.
- Toda escritura sigue pasando por `src/aplicacion/` en una transacción que audita y publica su evento; los cambios de esquema van en migraciones nuevas (una aplicada no se edita).
- Los tests de integración corren contra la base real, sin mocks de la base, y los que cubren un requisito lo nombran en el título.

## Fuentes

- [plan/requisitos/STC.md](../requisitos/STC.md)
- Contrato 5.2.1 inc. 7 y 7.7.2; PBCP Belgrano anexo 4

## Notas

- Creada por la sesión de revisión el 2026-11-28 con lo que quedó pendiente al integrar la PR #70 (comentarios de revisión en la PR).
- `requiere_humano: true`: todo lo del STC lo aprueba una persona.
- T1-84 depende de esta tarea: el control del arranque se monta sobre el modelo con historial.
- Implementada (agente autónomo). Plan seguido (TDD): dominio puro (`dominio/arranque.ts`: configuración que rige e instrumento vigente a cada fecha con el historial; `dominio/licencia.ts`: solo el umbral más chico y `avisosDeLaLinea`) → migración nueva `0003-historial-de-configuraciones-y-renovaciones.sql` con su test → casos de uso (`aplicacion/renovaciones.ts`, `lecturaDeRenovaciones.ts`, cambios en `sistemas.ts`, `avisos.ts` y `arranque.ts`) → rutas `POST /stc/sistemas-conectados/:id/renovaciones` y `PATCH …/renovaciones/:renovacionId` → SPEC.md.
- Decisiones de modelo (dentro del módulo, sin ADR: no cambian la arquitectura): (1) `sistemas_conectados` pasa a ser el historial de configuraciones de la línea, una por empresa, línea y `rige_desde`: un cambio de sistema con fecha futura es un alta nueva y no reemplaza a la actual hasta esa fecha; la edición queda para corregir. (2) El instrumento del alta sigue en sus columnas (sin migrar datos ni cambiar los eventos v1) y las renovaciones van en `stc.renovaciones`, con su vigencia; a cada fecha rige el instrumento que la cubre (si se superponen, el que vence más tarde). (3) La renovación referencia a su sistema por (`sistema_id`, `empresa_id`, `linea`) `on update cascade`: lleva siempre la empresa y la línea del sistema. (4) Eventos nuevos `stc.renovacion-registrada` y `stc.renovacion-actualizada` v1. (5) Avisos: por línea, del instrumento vigente de la configuración que rige; no salen si el día siguiente al vencimiento la línea ya queda cubierta (lectura de «si la renovación ya rige desde el vencimiento»); si el instrumento se ve por primera vez con 30 días o menos, solo el de 30; un aviso ya emitido para la línea, la referencia, el vencimiento y el umbral no se repite aunque la licencia siga en otra configuración. (6) Separación de funciones con `exigirConcesionario` (`tieneRol`) antes de buscar el registro: 403 a operador y subcontratista en alta y corrección del sistema y de sus renovaciones.
- Tests existentes que cambiaron por la spec (no para hacerlos pasar): el fixture `otraEmpresa` pasa de operador a concesionario de otra empresa (`otra-concesionaria`), para conservar el aislamiento entre empresas; el subcontratista que daba de alta pasa de 404 a 403 (va en el test nuevo de separación de funciones); «con 30 días o menos avisan los dos umbrales» y «una vigencia más corta» ahora esperan solo el de 30; el test de la tarea del worker ahora emite un aviso con la hora real y comprueba que la segunda corrida no suma nada; el título del 409 del alta y el del `unique` de la base dicen «desde la misma fecha»; el test de índices y de borrado suma `renovaciones`.
- REQ-STC-002 queda en `Estado: en-curso` con tests que lo nombran; lo pasa a `hecho` T1-85.
- Para T1-84: `evaluarConfiguracionDeArranque` ya lee el historial; montar las dos rutas nuevas con el plugin (vienen en `crearPluginDeStc`).
- Verificación: `pnpm verificar` en verde (ver la PR). Sin pantallas: no hay e2e. La revisión de `delta4c-dev:revision` se hizo en la misma sesión (no había herramienta para lanzar subagentes); el único hallazgo (aviso repetido si la misma licencia sigue en otra configuración de la línea) se corrigió con su test.
