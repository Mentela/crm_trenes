---
id: T1-53
titulo: Ambiente: residuos y materiales peligrosos, y gestión social con reuniones, convenios, permisos de paso y reclamos
etapa: 1
modulo: modulos/ambiente
estado: hecha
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
- Plan (sesión autónoma de T1-53): 1) dominio puro `residuos.ts` y `gestionSocial.ts` con tests; 2) migración `0009-residuos-y-gestion-social.sql` (catálogo de tipos de residuo, retiros, registros sociales, reclamos y avisos) con test contra la base; 3) casos de uso, rutas, contratos y tarea del worker; 4) tests de integración por criterio; 5) SPEC.md, verificación y revisión.
- Hecho: retiros de residuos (`/ambiente/residuos/retiros`, `/ambiente/residuos/tipos`, `/ambiente/residuos/totales`) con tipo de un catálogo con marca de peligroso (guardada en cada retiro), cantidad y unidad, origen (obra, ramal y km en el eje), transportista, destino y manifiesto; cierre con disposición final y certificado con huella, obligatorio si es peligroso (también en la base); totales por tipo, origen y período (mes o año), siempre por unidad. Reuniones, convenios y permisos de paso (`/ambiente/gestion-social/registros`) con fecha, ramal y km, partes y documento (acta, minuta, convenio o permiso) con huella; el vencimiento de convenios y permisos avisa con la tarea `ambiente.vencimiento-de-documentos` (clase `registro_social` en `avisos_vencimiento`). Reclamos (`/ambiente/gestion-social/reclamos`) con recepción, ubicación, estado (`recibido` → `en_tratamiento` → `respondido`, solo con la respuesta fechada → `cerrado`) y alerta del reclamo sin respuesta pasado el plazo (la deja la misma tarea `ambiente.vencimiento-de-documentos`, actor `sistema:ambiente.reclamo-sin-respuesta`: así no cambia la lista de tareas que compone `apps/worker` desde T1-62). Autorización por recurso en todo, con tests de otra empresa (404 y listados sin lo ajeno) y de mover a un ramal fuera del alcance.
- Interpretaciones a validar con el asesor: qué tipos del catálogo son peligrosos (el pliego no cita la ley); el certificado de disposición final como comprobante que cierra un retiro peligroso; el plazo de respuesta de los reclamos (15 días corridos por omisión, configurable con `plazoDeRespuestaDeReclamosDias`; cada reclamo guarda el que regía al recibirlo).
- Pendiente fuera del módulo (otra tarea): `apps/api` todavía no lee `plazoDeRespuestaDeReclamosDias` de su configuración y usa el de omisión. Sin pantallas: el criterio no las pide.
- Limitación conocida (igual que en las licencias): si se edita el vencimiento de un convenio que ya avisó «vencido», no vuelve a avisar, porque `avisos_vencimiento` es único por documento y estado.
- Revisión: no había herramienta de subagentes en la sesión; la revisión de código y seguridad la hizo la misma sesión con los roles de `revisor-codigo` y `revisor-seguridad`. Corrigió que el evento del registro social publicaba las partes y el asunto (pueden nombrar personas).
