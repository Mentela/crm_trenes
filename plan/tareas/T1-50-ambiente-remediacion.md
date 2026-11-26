---
id: T1-50
titulo: Ambiente: remediación de los pasivos a cargo del concesionario
etapa: 1
modulo: modulos/ambiente
estado: lista
depende: [T1-49]
requisitos: [REQ-AMB-008]
requiere_humano: false
---

## Objetivo

Seguir la remediación de cada pasivo a cargo del concesionario hasta su cierre con evidencia.

## Criterio de aceptación

- Un pasivo a cargo del concesionario tiene responsable, plan con fecha comprometida y estado; no pasa a «remediado» sin evidencia de cierre (fotos con huella y, si corresponde, informe o análisis).
- Una fecha comprometida vencida sin remediar genera una alerta (tarea programada).
- El listado de pasivos abiertos a cargo del concesionario se emite por línea con fecha de corte.
- Cada tabla de negocio lleva `empresa_id` y, cuando aplica, `linea` y `ramal`, con índice (`docs/arquitectura.md`, multiempresa; contrato 7.2.10.2). Los listados filtran en SQL con `filtroDeAlcance` y las rutas por id cargan el pasivo o su plan de remediación y llaman `exigir(usuario, accion, { tipo, id, empresa, linea, ramal })` antes de leer o escribir (`config.permiso` solo mira el rol); el alta toma la empresa del usuario autenticado, nunca del cuerpo, y rechaza una línea o un ramal fuera de su alcance. En una edición, `empresa_id` no cambia nunca, y si cambian la línea o el ramal el caso de uso llama también `exigir(usuario, "escribir", …)` sobre la ubicación nueva (test: mover un registro a un ramal fuera del alcance se rechaza). Test de integración con un usuario de otra empresa que no ve nada ajeno en los listados y recibe 404 al leer o modificar el pasivo o su plan de remediación.
- Pasa REQ-AMB-008 a `Estado: hecho`, con al menos un test que lo nombra en el título.

## Fuentes

- [plan/requisitos/AMB.md](../requisitos/AMB.md)
- Contrato 19.5.2 a 19.5.4

## Notas

- Creada por T0-30 (planificación de la etapa 1).
- Ajustada por la revisión de la PR #40: autorización por recurso (`config.permiso` solo mira el rol; el alcance sobre el recurso lo aplica el caso de uso, `plataforma/identidad/src/plugin.ts`).
- Ajustada por la segunda revisión de la PR #40 (sesión principal): en la edición, `empresa_id` inmutable y la ubicación nueva también pasa por `exigir`.
