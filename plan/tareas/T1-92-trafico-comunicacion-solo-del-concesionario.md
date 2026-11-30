---
id: T1-92
titulo: Tráfico: la decisión del sistema de tráfico y su comunicación a la AC solo las registra el concesionario
etapa: 1
modulo: modulos/trafico
estado: hecha
depende: [T1-82]
requisitos: [REQ-TRA-002]
requiere_humano: true
---

## Objetivo

Cerrar lo que quedó de la revisión de la PR #74 (T1-82): hoy cualquier rol que escribe, incluido un operador en su propia empresa, puede registrar la decisión sobre el sistema de tráfico y su comunicación a la AC, y una nota con fecha anterior a la última comunicación queda guardada sin avisar.

## Criterio de aceptación

- **Separación de funciones:** registrar o editar la decisión de una línea y registrar su comunicación a la AC exigen, en el caso de uso, el rol `concesionario` en `usuario.roles`; un operador o un subcontratista con la línea en su alcance recibe 403 (test REQ-TRA-002).
- Una comunicación cuya fecha de nota es anterior a la de la última comunicación ya registrada de la misma decisión se rechaza con 422 y el motivo (test REQ-TRA-002).
- El test HTTP que dice comprobar los hitos los comprueba de verdad (estado de los dos hitos en la respuesta).
- Deja REQ-TRA-002 en `Estado: en-curso`, con sus tests nombrándolo: lo pasa a `hecho` T1-85.
- Toda escritura sigue pasando por `src/aplicacion/` en una transacción que audita y publica su evento; los cambios de esquema van en migraciones nuevas (una aplicada no se edita).
- Los tests de integración corren contra la base real, sin mocks de la base, y los que cubren un requisito lo nombran en el título.

## Fuentes

- [plan/requisitos/TRA.md](../requisitos/TRA.md)
- Contrato 5.2.1 inc. 7, 5.2.2 inc. 2 y 7.7.2; PBCG 3.2.11

## Notas

- Creada por la sesión de revisión el 2026-11-28 con lo que quedó pendiente al integrar la PR #74 (comentarios de revisión en la PR).
- `requiere_humano: true`: es una comunicación ante la autoridad, como T1-82.
- Plan (2026-11-30, sesión autónoma): (1) tests primero en `src/http/decisiones.test.ts` y `src/dominio/decision.test.ts`; (2) `exigirConcesionario` en `src/aplicacion/comun.ts`, llamado después de `exigir` en el alta, la edición y la comunicación (fuera del alcance sigue siendo 404, como piden los tests existentes); (3) `erroresDeComunicacion` recibe la fecha de la última comunicación registrada; el caso de uso la lee antes de subir la constancia y de nuevo dentro de la transacción, con la decisión bloqueada; (4) el test de ida y vuelta compara los dos hitos (`en_curso` sin comunicación vigente, `cumplido` al comunicar de nuevo).
- Hecho: separación de funciones con 403 para operador y subcontratista con la línea en su alcance (alta, edición y comunicación); 422 `comunicacion-invalida` con el motivo en `errores` si la nota es anterior a la última comunicación de la decisión (la misma fecha se admite); descripciones OpenAPI de 403 y 422 y `SPEC.md` al día. Sin migraciones: no cambia el esquema. REQ-TRA-002 queda `en-curso` (lo cierra T1-85).
- Orden de los chequeos en el alta: los datos inválidos responden 422 antes que el 403 por rol (se mantuvo el orden previo: validación, alcance y rol).
- Verificación: `pnpm verificar` en verde (310 archivos, 2922 tests). Sin pantallas: no corresponde e2e.
- Revisión: en esta sesión no había herramienta de subagentes; se revisó el diff contra la spec siguiendo los roles de `revisor-codigo` y `revisor-seguridad` sin hallazgos críticos ni altos.

