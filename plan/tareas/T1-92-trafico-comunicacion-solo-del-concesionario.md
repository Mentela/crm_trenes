---
id: T1-92
titulo: Tráfico: la decisión del sistema de tráfico y su comunicación a la AC solo las registra el concesionario
etapa: 1
modulo: modulos/trafico
estado: lista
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
