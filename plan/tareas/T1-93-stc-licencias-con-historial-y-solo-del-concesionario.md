---
id: T1-93
titulo: STC: renovación de la licencia cargada por adelantado con historial de instrumentos, y solo el concesionario configura el sistema conectado
etapa: 1
modulo: modulos/stc
estado: lista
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
