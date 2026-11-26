---
id: T1-53
titulo: Ambiente: residuos y materiales peligrosos, y gestión social con reuniones, convenios, permisos de paso y reclamos
etapa: 1
modulo: modulos/ambiente
estado: lista
depende: [T1-46]
requisitos: [REQ-AMB-011, REQ-AMB-012]
requiere_humano: false
---

## Objetivo

Registrar los retiros de residuos hasta su disposición final y la gestión social con las comunidades.

## Criterio de aceptación

- Cada retiro registra tipo (catálogo con marca de peligroso), cantidad y unidad, origen, transportista y destino; un retiro peligroso no se cierra sin el certificado de disposición final con huella; totales por tipo, origen y período.
- Cada reunión, convenio o permiso de paso tiene fecha, ramal y km, partes y documento con huella; uno con vencimiento avisa antes.
- Cada reclamo tiene recepción, ubicación, estado y respuesta fechada; sin respuesta pasado el plazo configurado genera una alerta.
- Cada tabla de negocio lleva `empresa_id` y, cuando aplica, `linea` y `ramal`, con índice (`docs/arquitectura.md`, multiempresa; contrato 7.2.10.2). Los listados filtran en SQL con `filtroDeAlcance` y las rutas por id cargan el retiro, la reunión, el convenio o el reclamo y llaman `exigir(usuario, accion, { tipo, id, empresa, linea, ramal })` antes de leer o escribir (`config.permiso` solo mira el rol); el alta toma la empresa del usuario autenticado, nunca del cuerpo, y rechaza una línea o un ramal fuera de su alcance. En una edición, `empresa_id` no cambia nunca, y si cambian la línea o el ramal el caso de uso llama también `exigir(usuario, "escribir", …)` sobre la ubicación nueva (test: mover un registro a un ramal fuera del alcance se rechaza). Test de integración con un usuario de otra empresa que no ve nada ajeno en los listados y recibe 404 al leer o modificar el retiro, la reunión, el convenio o el reclamo.
- Pasa REQ-AMB-011 a `Estado: hecho`, con al menos un test que lo nombra en el título.
- Pasa REQ-AMB-012 a `Estado: hecho`, con al menos un test que lo nombra en el título.

## Fuentes

- [plan/requisitos/AMB.md](../requisitos/AMB.md)
- Técnico 21.4, 25.2.10.17, 25.3.14 y 25.3.26.1; contrato 19.1.1, 19.3.1 y 19.6.8

## Notas

- Creada por T0-30 (planificación de la etapa 1).
- Ajustada por la revisión de la PR #40: autorización por recurso (`config.permiso` solo mira el rol; el alcance sobre el recurso lo aplica el caso de uso, `plataforma/identidad/src/plugin.ts`).
- Ajustada por la segunda revisión de la PR #40 (sesión principal): en la edición, `empresa_id` inmutable y la ubicación nueva también pasa por `exigir`.
