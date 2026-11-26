---
id: T1-48
titulo: Ambiente: SGAS versionado, licencias y permisos, y legajos ambientales de contratistas
etapa: 1
modulo: modulos/ambiente
estado: lista
depende: [T1-46]
requisitos: [REQ-AMB-004, REQ-AMB-005, REQ-AMB-014]
requiere_humano: false
---

## Objetivo

Registrar los documentos ambientales con vigencia y vencimiento: versiones del SGAS, licencias y permisos, y el legajo de cada contratista, proveedor o explotador. La presentación del SGAS con constancia ante la AC es T1-78.

## Criterio de aceptación

- Cada versión del SGAS tiene fecha, responsable, normas de referencia y documento con huella; no borra las anteriores y se sabe cuál regía en cada fecha; sin versión presentada, un reloj que vence en la TdP avisa antes.
- Cada licencia o permiso tiene autoridad, número, alcance, emisión, vencimiento y documento con huella; avisa antes del vencimiento con anticipación configurable; lo vinculado a un permiso vencido figura «sin permiso vigente».
- Cada legajo tiene permisos, seguros y plan de gestión ambiental con vencimiento; con uno vencido o faltante figura «no habilitado ambientalmente» y asignarlo genera una alerta.
- Rutas con `config.permiso` (y el criterio de alcance de abajo); los avisos son tareas programadas en `src/worker.ts`.
- Cada tabla de negocio lleva `empresa_id` y, cuando aplica, `linea` y `ramal`, con índice (`docs/arquitectura.md`, multiempresa; contrato 7.2.10.2). Los listados filtran en SQL con `filtroDeAlcance` y las rutas por id cargan la versión del SGAS, la licencia o el legajo y llaman `exigir(usuario, accion, { tipo, id, empresa, linea, ramal })` antes de leer o escribir (`config.permiso` solo mira el rol); el alta toma la empresa del usuario autenticado, nunca del cuerpo, y rechaza una línea o un ramal fuera de su alcance. En una edición, `empresa_id` no cambia nunca, y si cambian la línea o el ramal el caso de uso llama también `exigir(usuario, "escribir", …)` sobre la ubicación nueva (test: mover un registro a un ramal fuera del alcance se rechaza). Test de integración con un usuario de otra empresa que no ve nada ajeno en los listados y recibe 404 al leer o modificar la versión del SGAS, la licencia o el legajo.
- Deja REQ-AMB-004 en `Estado: en-curso`, con sus tests nombrándolo: lo pasa a `hecho` T1-78.
- Pasa REQ-AMB-005 a `Estado: hecho`, con al menos un test que lo nombra en el título.
- Pasa REQ-AMB-014 a `Estado: hecho`, con al menos un test que lo nombra en el título.

## Fuentes

- [plan/requisitos/AMB.md](../requisitos/AMB.md)
- Contrato 19.1.1, 19.1.2, 19.3.2, 19.6.6, 21.4 y 10.3

## Notas

- Creada por T0-30 (planificación de la etapa 1).
- Ajustada por la revisión de la PR #40: autorización por recurso (`config.permiso` solo mira el rol; el alcance sobre el recurso lo aplica el caso de uso, `plataforma/identidad/src/plugin.ts`).
- Ajustada por la segunda revisión de la PR #40 (sesión principal): en la edición, `empresa_id` inmutable y la ubicación nueva también pasa por `exigir`.
