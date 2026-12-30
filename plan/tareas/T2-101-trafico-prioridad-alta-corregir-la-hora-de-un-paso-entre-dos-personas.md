---
id: T2-101
titulo: Tráfico: prioridad alta: corregir la hora de un paso ya informado, entre dos personas
etapa: 2
modulo: modulos/trafico
estado: lista
depende: [T2-05, T2-88, T2-102]
requisitos: [REQ-TRA-001]
requiere_humano: true
---

## Objetivo

De la hora del primer paso de un tren depende si responde BCyL o el concesionario (contrato 5.5.2). Los pasos no se editan ni se borran, así que hoy una hora mal informada deja al tren del lado equivocado para siempre. **Va antes de la primera toma de posesión real.**

## Criterio de aceptación

- Una persona del concesionario pide la corrección, con la hora corregida, el motivo y el respaldo, y la confirma otra. Quien la pidió no la confirma (409 o 403, el que use el módulo). El operador que informó el paso no puede pedirla ni confirmarla (403) (tests por ruta).
- No se edita ni se borra nada: es un registro nuevo que apunta al paso. Quedan a la vista la hora original, la corregida, quién la pidió, quién la confirmó y por qué (test). La base rechaza cambiar o borrar el registro (test).
- Vale para la hora de cualquier paso, no solo del primero. Una hora posterior al reloj da 422 (tests).
- Con la corrección confirmada, de quién es el tren se vuelve a calcular con la hora corregida y se publica un evento. Mientras está pedida no cambia nada (tests).
- El 409 al cambiar la hora de la toma de posesión mira la hora corregida (test).
- Usa el mismo candado por línea que las transiciones, con la carrera probada entre confirmar una corrección, informar un paso y cambiar la hora de la toma.
- La confirmación dice si el tren cambia de lado, y de cuál a cuál (test).
- Toda escritura pasa por `src/aplicacion/` en una transacción que audita y publica su evento en el outbox; el evento queda en `SPEC.md`. La tabla nueva lleva `empresa_id` y `linea`, con índice. Migración nueva: una aplicada no se edita.
- Rutas con `config.permiso` y OpenAPI. Un usuario de otra empresa no ve nada ajeno y recibe 404. Tests vistos en rojo antes. Los asserts existentes no se aflojan. `pnpm verificar` en verde.

## Fuentes

- Contrato 5.4.1 y 5.5.2; técnico 9.2
- [plan/requisitos/TRA.md](../requisitos/TRA.md)

## Notas

- **Sensible, prioridad alta.** Al cerrarla lleva la sección «Para la revisión final»: tema 5 (STC y sistema de tráfico).
- Decidida por la sesión de revisión, 2026-12-30, por delegación, en la revisión de la PR #633.
- Ajustada el 2026-12-30 por [T2-103](T2-103-plan-seguimientos-de-las-pr-631-y-633.md): va después de [T2-102](T2-102-trafico-prioridad-alta-la-hora-de-la-toma-dice-que-trenes-cambian-de-lado.md).
- Si la colección es nueva, la suma a la lista que declara el módulo para [T2-89](T2-89-api-conectar-la-toma-de-posesion-de-trafico.md).
