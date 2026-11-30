---
id: T1-76
titulo: Bienes: cierre del informe conjunto y observaciones y discrepancias en una sola oportunidad
etapa: 1
modulo: modulos/bienes
estado: hecha
depende: [T1-45, T1-88]
requisitos: [REQ-BIE-003, REQ-BIE-005]
requiere_humano: true
---

## Objetivo

Cerrar el informe conjunto de existencia y estado ante el Concedente y registrar las observaciones, que caducan al cerrarlo. Hace caducar un derecho: lo aprueba una persona.

## Criterio de aceptación

- El informe no se cierra con bienes «no relevados».
- La identidad de los ocupantes (contrato 6.1.2) entra al informe solo por la función de T1-88, con el rol `datos_reservados` y auditada; sin el rol, el informe no se genera.
- Una observación se guarda por bien con texto, fotos (huella, autor y hora de captura) y el dato del anexo que contradice; el bien queda «en discrepancia».
- Cerrado el informe inicial, una observación nueva de estado sobre un bien transferido se rechaza.
- Cada tabla de negocio lleva `empresa_id` y, cuando aplica, `linea` y `ramal`, con índice (`docs/arquitectura.md`, multiempresa; contrato 7.2.10.2). Los listados filtran en SQL con `filtroDeAlcance` y las rutas por id cargan el informe o la observación (a través de su bien) y llaman `exigir(usuario, accion, { tipo, id, empresa, linea, ramal })` antes de leer o escribir (`config.permiso` solo mira el rol); el alta toma la empresa del usuario autenticado, nunca del cuerpo, y rechaza una línea o un ramal fuera de su alcance. En una edición, `empresa_id` no cambia nunca, y si cambian la línea o el ramal el caso de uso llama también `exigir(usuario, "escribir", …)` sobre la ubicación nueva (test: mover un registro a un ramal fuera del alcance se rechaza). Test de integración con un usuario de otra empresa que no ve nada ajeno en los listados y recibe 404 al leer o modificar el informe o la observación (a través de su bien).
- Pasa REQ-BIE-003 a `Estado: hecho` (es la última tarea del grafo que lo cubre; antes: T1-44), con al menos un test que lo nombra en el título.
- Pasa REQ-BIE-005 a `Estado: hecho`, con al menos un test que lo nombra en el título.

## Fuentes

- [plan/requisitos/BIE.md](../requisitos/BIE.md)
- Contrato 6.1.3, 6.1.5, 6.3.5 y 5.2.7; circular 5, consulta 63; PBCG 4.2.1.8 y 4.2.1.9

## Notas

- Creada por T0-30 (planificación de la etapa 1). `requiere_humano: true`: es una hoja del grafo (ninguna tarea automática depende de ella) y va después de las tareas automáticas de su módulo.
- Ajustada por la revisión de la PR #40: autorización por recurso (`config.permiso` solo mira el rol; el alcance sobre el recurso lo aplica el caso de uso, `plataforma/identidad/src/plugin.ts`).
- Ajustada por la segunda revisión de la PR #40 (sesión principal): en la edición, `empresa_id` inmutable y la ubicación nueva también pasa por `exigir`.
- Ajustada por la tercera revisión de la PR #40 (sesión principal): la identidad de los ocupantes entra por T1-88.
- Plan (agente autónomo): (1) migración `0005-informe-conjunto-y-observaciones.sql` (informes por empresa y línea, observaciones y sus fotos; nada cambia ni se borra); (2) dominio puro `dominio/observacion.ts` con sus tests (observación, fotos, única oportunidad, cierre sin no relevados); (3) tests de integración de las rutas con REQ-BIE-003 y REQ-BIE-005 en el título; (4) casos de uso `aplicacion/observaciones.ts` e `aplicacion/informesConjuntos.ts`, el reloj que deja de avisar con el informe cerrado y `enDiscrepancia` en el listado del relevamiento; (5) rutas, esquemas, eventos y SPEC; (6) verificación y revisión.
- Hecha. Observaciones (REQ-BIE-005): `POST/GET /bienes/observaciones`, `GET /bienes/observaciones/:id` y `POST /bienes/observaciones/:id/fotos`, solo sobre bienes transferidos, con texto, `datoDelAnexo { campo, valor }`, `pideDesafectacion` (6.1.3) y fotos con huella SHA-256, nombre, autor y hora de captura (ISO 8601 con zona, no futura, sin repetir huella). El bien queda `enDiscrepancia` en `GET /bienes/relevamientos` y en el informe cerrado. Cerrado el informe de la línea, una observación o una foto nueva da 422 `informe-inicial-cerrado` (6.3.5); la observación y el cierre comparten un `pg_advisory_xact_lock` por empresa y línea. Eventos `bienes.observacion-registrada` y `bienes.observacion-ampliada`.
- Hecha. Cierre (REQ-BIE-003): `POST /bienes/informes-conjuntos` con `{ linea, motivo }` y `config.permiso: { rol: "datos_reservados", accion: "escribir", recurso: "bienes.informe-conjunto" }`; exige escribir en la línea entera (sin ramal), uno por empresa y línea (409), 422 `informe-con-bienes-sin-relevar` con cada bien en `errores`. La identidad de los ocupantes entra solo por `identidadesDeOcupantes` de T1-88 dentro de la misma transacción (sin el rol, 403 y no se genera; si el cierre falla, sus lecturas auditadas se deshacen). El informe guardado, su auditoría y el evento `bienes.informe-conjunto-cerrado` no llevan la identidad; la respuesta del cierre y `POST /bienes/informes-conjuntos/:id/documento` (rol y motivo) la traen con `cache-control: no-store`. `GET /bienes/informes-conjuntos` y `/:id` filtran por empresa y línea. El reloj de los 120 días deja de avisar a la empresa y línea con el informe cerrado.
- Decisiones: el informe es de la línea entera (no tiene ramal; quien está restringido a algunos ramales no lo cierra ni lo ve, misma semántica que `exigir`). Ni el informe ni la observación se editan (constancias; la base rechaza UPDATE): por eso el criterio de la edición que mueve a otro ramal no aplica; la observación se autoriza por la ubicación actual de su bien, como el relevamiento. El documento relee la identidad actual de `bienes.ocupantes` (no se copia el dato reservado a otra tabla); `identidadesDeOcupantes` audita todas las ocupaciones visibles de la línea, aunque alguna sea posterior al cierre.
- Se extendieron (sin aflojar) los dos tests que enumeran todo lo del módulo: las rutas con su permiso (`http/plugin.test.ts`) y las columnas de alcance (`db/migraciones.test.ts`). El tipo `ItemDelRelevamiento` de la web toma `enDiscrepancia` como opcional (la pantalla todavía no lo muestra).
- Pendiente fuera del módulo (para la sesión principal): (a) el archivo de cada foto no se sube al almacén con bloqueo de objetos de `@crm/archivos`: haría falta sumar la dependencia (cambia `pnpm-lock.yaml`) y que `apps/api/src/registro.ts` le pase `almacen` a `crearPluginDeBienes`; hoy la observación guarda la huella, el nombre, el autor y la hora de captura que manda el cliente. (b) Bloquear el alta y la edición de relevamientos después del cierre (el informe guardado no cambia, pero el relevamiento vivo sí). (c) Mostrar la discrepancia y el cierre en las pantallas de `src/web/`.
- Revisión: la sesión no tiene herramienta para lanzar subagentes; la hice yo con los criterios de `revisor-codigo` y `revisor-seguridad`. Hallazgo corregido: dos pedidos en paralelo que suman la misma foto chocaban con la restricción única (500); ahora las fotos ya cargadas se releen con el candado tomado.
