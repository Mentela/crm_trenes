---
id: T1-49
titulo: Ambiente: pasivos detectados clasificados contra la línea de base aprobada y reloj de 20 días hábiles
etapa: 1
modulo: modulos/ambiente
estado: lista
depende: [T1-47]
requisitos: [REQ-AMB-006, REQ-AMB-007]
requiere_humano: false
---

## Objetivo

Registrar los pasivos detectados después de la TdP y clasificarlos contra la línea de base aprobada, con el reloj del pasivo preexistente no conocido. La comunicación a la AC con constancia es T1-79.

## Criterio de aceptación

- Al registrar un pasivo se muestran los de la línea de base aprobada del mismo ramal dentro de la tolerancia.
- La clasificación es una de tres, exige fundamento y queda en la auditoría; sin línea de base aprobada nada se clasifica como «incluido en la línea de base».
- «Preexistente no conocido» abre un reloj que vence al final del vigésimo día hábil desde la detección, sin feriados nacionales.
- Cada tabla de negocio lleva `empresa_id` y, cuando aplica, `linea` y `ramal`, con índice (`docs/arquitectura.md`, multiempresa; contrato 7.2.10.2). Los listados filtran en SQL con `filtroDeAlcance` y las rutas por id cargan el pasivo y llaman `exigir(usuario, accion, { tipo, id, empresa, linea, ramal })` antes de leer o escribir (`config.permiso` solo mira el rol); el alta toma la empresa del usuario autenticado, nunca del cuerpo, y rechaza una línea o un ramal fuera de su alcance. En una edición, `empresa_id` no cambia nunca, y si cambian la línea o el ramal el caso de uso llama también `exigir(usuario, "escribir", …)` sobre la ubicación nueva (test: mover un registro a un ramal fuera del alcance se rechaza). Test de integración con un usuario de otra empresa que no ve nada ajeno en los listados y recibe 404 al leer o modificar el pasivo.
- Pasa REQ-AMB-006 a `Estado: hecho`, con al menos un test que lo nombra en el título.
- Deja REQ-AMB-007 en `Estado: en-curso`, con sus tests nombrándolo: lo pasa a `hecho` T1-79.

## Fuentes

- [plan/requisitos/AMB.md](../requisitos/AMB.md)
- Contrato 19.5.1 a 19.5.3, 23.7 y 30.2.1

## Notas

- Creada por T0-30 (planificación de la etapa 1).
- Ajustada por la revisión de la PR #40: autorización por recurso (`config.permiso` solo mira el rol; el alcance sobre el recurso lo aplica el caso de uso, `plataforma/identidad/src/plugin.ts`).
- Ajustada por la segunda revisión de la PR #40 (sesión principal): en la edición, `empresa_id` inmutable y la ubicación nueva también pasa por `exigir`.
