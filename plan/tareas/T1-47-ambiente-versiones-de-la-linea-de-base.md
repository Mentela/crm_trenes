---
id: T1-47
titulo: Ambiente: versiones congeladas de la línea de base, acto de la AC, reloj hasta la TdP y exportación de pasivos
etapa: 1
modulo: modulos/ambiente
estado: lista
depende: [T1-46]
requisitos: [REQ-AMB-002, REQ-AMB-003]
requiere_humano: false
---

## Objetivo

Congelar la línea de base en versiones con la huella de su contenido y registrar el acto de la AC que la aprueba u observa, con el reloj que vence en la TdP. La presentación con constancia ante la AC es T1-78.

## Criterio de aceptación

- Congelar crea una versión con la huella de puntos, pasivos y fotos; un cambio posterior crea una versión nueva y conserva la anterior.
- La versión pasa a «aprobada» u «observada» solo al registrar el acto de la AC con su fecha.
- Un reloj vence en la fecha de TdP configurada y avisa antes si no hay versión presentada (tarea programada en `src/worker.ts`).
- El listado de pasivos por línea y ramal se exporta con fotos y coordenadas.
- Cada tabla de negocio lleva `empresa_id` y, cuando aplica, `linea` y `ramal`, con índice (`docs/arquitectura.md`, multiempresa; contrato 7.2.10.2). Los listados filtran en SQL con `filtroDeAlcance` y las rutas por id cargan la versión de la línea de base y llaman `exigir(usuario, accion, { tipo, id, empresa, linea, ramal })` antes de leer o escribir (`config.permiso` solo mira el rol); el alta toma la empresa del usuario autenticado, nunca del cuerpo, y rechaza una línea o un ramal fuera de su alcance. En una edición, `empresa_id` no cambia nunca, y si cambian la línea o el ramal el caso de uso llama también `exigir(usuario, "escribir", …)` sobre la ubicación nueva (test: mover un registro a un ramal fuera del alcance se rechaza). Test de integración con un usuario de otra empresa que no ve nada ajeno en los listados y recibe 404 al leer o modificar la versión de la línea de base.
- Pasa REQ-AMB-002 a `Estado: hecho` (es la última tarea del grafo que lo cubre; antes: T1-46), con al menos un test que lo nombra en el título.
- Deja REQ-AMB-003 en `Estado: en-curso`, con sus tests nombrándolo: lo pasa a `hecho` T1-78.

## Fuentes

- [plan/requisitos/AMB.md](../requisitos/AMB.md)
- Contrato 19.4.1 a 19.4.3; anexo IV 5.5

## Notas

- Creada por T0-30 (planificación de la etapa 1).
- Ajustada por la revisión de la PR #40: autorización por recurso (`config.permiso` solo mira el rol; el alcance sobre el recurso lo aplica el caso de uso, `plataforma/identidad/src/plugin.ts`).
- Ajustada por la segunda revisión de la PR #40 (sesión principal): en la edición, `empresa_id` inmutable y la ubicación nueva también pasa por `exigir`.
