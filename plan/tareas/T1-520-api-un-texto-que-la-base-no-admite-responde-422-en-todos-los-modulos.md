---
id: T1-520
titulo: API: un texto que la base no admite responde 422 en todos los módulos
etapa: 1
modulo: apps/api
estado: lista
depende: [T1-519]
requisitos: [REQ-PLA-001, REQ-PLA-003]
requiere_humano: false
---

## Objetivo

Un texto con U+0000 responde 500 en sucesos, ambiente, bienes, STC, peaje y tráfico (los lugares están en la nota de [T1-513](T1-513-acceso-un-texto-con-un-caracter-nulo-responde-422.md)). Uno con un surrogate sin pareja puede ser peor: en una columna de texto se guarda cambiado y sin aviso, en registros que después no se editan (contrato 24.3.3). **Tiene que estar antes de cargar datos reales de sucesos.**

## Criterio de aceptación

- El control de `@crm/nucleo` ([T1-519](T1-519-nucleo-la-funcion-que-dice-que-textos-no-admite-la-base.md)) se monta una sola vez en la API, para las rutas de todos los módulos. Va después de la identidad: sin permiso sigue siendo 401 o 403.
- Un test recorre las rutas de todos los módulos según sus esquemas, exportación incluida: cada campo de texto con uno de estos caracteres responde 422 y nombra el campo. Una ruta nueva queda cubierta sin sumar código.
- Si el esquema de una ruta usa algo que el control no recorre, el test falla.
- No se guarda nada en las tablas, la auditoría ni el outbox.
- El OpenAPI declara el 422 donde corresponde. Los asserts existentes no se aflojan. Si uno exige 400 para un campo con patrón o lista cerrada con uno de estos caracteres, la nota dice qué exigía y qué exige. `pnpm verificar` en verde.

## Fuentes

- Contrato 24.3.3; REQ-PLA-001 y REQ-PLA-003.

## Notas

- Las rutas que reciben archivos no pasan por acá: la nota dice qué control tiene el nombre del archivo.
- Pedida por la sesión de revisión en la PR #531, 2026-12-25.
