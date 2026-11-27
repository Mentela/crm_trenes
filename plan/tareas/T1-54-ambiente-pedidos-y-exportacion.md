---
id: T1-54
titulo: Ambiente: pedidos de información de la AC con su reloj y exportación ambiental con huellas
etapa: 1
modulo: modulos/ambiente
estado: hecha
depende: [T1-46, T1-56]
requisitos: [REQ-AMB-017, REQ-AMB-021]
requiere_humano: false
---

## Objetivo

Registrar los pedidos de información de la AC con su reloj y armar la respuesta con documentos del repositorio del módulo; exportar todos los antecedentes ambientales en formato abierto con la exportación de `plataforma/db` (T1-56). El envío de la respuesta con constancia es T1-79.

## Criterio de aceptación

- Cada pedido tiene fecha, requirente y plazo y abre un reloj; la respuesta se arma con documentos del módulo, cada uno con su huella, que quedan vinculados al pedido.
- La exportación incluye línea de base con fotos, SGAS, licencias, inspecciones, incidentes, pasivos y reportes, con sus huellas verificables (test que altera un archivo y falla la verificación).
- Cada tabla de negocio lleva `empresa_id` y, cuando aplica, `linea` y `ramal`, con índice (`docs/arquitectura.md`, multiempresa; contrato 7.2.10.2). Los listados filtran en SQL con `filtroDeAlcance` y las rutas por id cargan el pedido y llaman `exigir(usuario, accion, { tipo, id, empresa, linea, ramal })` antes de leer o escribir (`config.permiso` solo mira el rol); el alta toma la empresa del usuario autenticado, nunca del cuerpo, y rechaza una línea o un ramal fuera de su alcance. En una edición, `empresa_id` no cambia nunca, y si cambian la línea o el ramal el caso de uso llama también `exigir(usuario, "escribir", …)` sobre la ubicación nueva (test: mover un registro a un ramal fuera del alcance se rechaza). Test de integración con un usuario de otra empresa que no ve nada ajeno en los listados y recibe 404 al leer o modificar el pedido.
- La exportación incluye solo lo que está dentro del alcance de quien la pide (`filtroDeAlcance` en SQL: empresa, línea y ramal), no incluye datos personales reservados (opción por omisión de T1-56) y queda auditada; test con datos de dos empresas y dos ramales: un usuario de una no recibe nada de la otra ni del otro ramal, **tampoco en las tablas hijas** (filtradas por su camino hasta la tabla raíz, con el filtro obligatorio de T1-56, armado con `condicionDeAlcance`).
- Deja REQ-AMB-017 en `Estado: en-curso`, con sus tests nombrándolo: lo pasa a `hecho` T1-79.
- Pasa REQ-AMB-021 a `Estado: hecho` (es la última tarea del grafo que lo cubre; antes: T1-46), con al menos un test que lo nombra en el título.

## Fuentes

- [plan/requisitos/AMB.md](../requisitos/AMB.md)
- Contrato 19.6.8, 24.1.5 y 24.3.3

## Notas

- Creada por T0-30 (planificación de la etapa 1).
- Ajustada por la revisión de la PR #40: autorización por recurso (`config.permiso` solo mira el rol; el alcance sobre el recurso lo aplica el caso de uso, `plataforma/identidad/src/plugin.ts`).
- Ajustada por la segunda revisión de la PR #40 (sesión principal): filtro por alcance también en las tablas hijas.
- Ajustada por la segunda revisión de la PR #40 (sesión principal): en la edición, `empresa_id` inmutable y la ubicación nueva también pasa por `exigir`.
- Ajustada por la cuarta revisión de la PR #40 (sesión principal): usa `condicionDeAlcance` de T1-56.
- Plan (T1-54, agente autónomo): 1) migración `0010-pedidos-de-informacion.sql` (pedidos con plazo y vencimiento, documentos vinculados inmutables, `reservado` en el reclamante y el contacto de los reclamos); 2) dominio puro con tests (`dominio/pedidos.ts`: validación, reloj con `@crm/plazos`, clase del documento según su origen); 3) casos de uso y rutas de los pedidos con tests de integración por criterio; 4) exportación con `exportarEsquema` y un filtro por tabla armado con `condicionDeAlcance`, con su test de dos empresas y dos ramales; 5) SPEC.md, `docs/arquitectura.md` y requisitos.
- Hecho: pedidos en [aplicacion/pedidos.ts](../../modulos/ambiente/src/aplicacion/pedidos.ts) y [http/pedidos.ts](../../modulos/ambiente/src/http/pedidos.ts) (`GET`, `POST /ambiente/pedidos-de-informacion`, `GET`, `PATCH …/:id`, `POST …/:id/documentos`), con tests en [http/pedidos.test.ts](../../modulos/ambiente/src/http/pedidos.test.ts) y [dominio/pedidos.test.ts](../../modulos/ambiente/src/dominio/pedidos.test.ts). Exportación en [aplicacion/exportacion.ts](../../modulos/ambiente/src/aplicacion/exportacion.ts) (`GET /ambiente/exportacion?formato=csv|json`), con test en [http/exportacion.test.ts](../../modulos/ambiente/src/http/exportacion.test.ts). Eventos nuevos documentados en SPEC.md. REQ-AMB-017 queda `en-curso` (lo cierra T1-79) y REQ-AMB-021 pasa a `hecho`.
- Decisiones dentro del alcance: el plazo se carga como lo fija la AC (`cantidad` de días hábiles administrativos o corridos) y el vencimiento se guarda calculado (fin del último día, hora argentina; en corridos, si cae en inhábil pasa al hábil siguiente, contrato 1.2.1.15). El reloj se calcula al leer (`en_curso`, `por_vencer`, `vencido`); no hay tarea programada de aviso: si se quiere una alerta, puede sumarla T1-79 junto con el cumplimiento. Los documentos del repositorio que se pueden vincular son fotos de la línea de base, documentos de los registros sociales (actas, minutas, convenios, permisos de paso) y documentos de licencias; un mapa u otro documento se sube para el pedido. Un documento tiene que ser de la empresa del pedido (422) y estar en el alcance del usuario (404). El requirente no se publica en los eventos (puede ser el nombre de un funcionario). La exportación devuelve en JSON el manifiesto y cada archivo con su contenido UTF-8 (no hay librería de ZIP en el repo y sumar una no era necesario); las fotos salen como filas con clave, versión y huella del almacén, no los binarios. Sin restricción de línea o ramal se exporta todo lo de la empresa; restringido a ramales, no salen el SGAS ni las versiones de la línea de base (no tienen ramal), igual que en la lectura.
- «Reportes» y «auditorías» ambientales del criterio de REQ-AMB-021 todavía no tienen tabla en el módulo: cuando una tarea las agregue, la exportación falla hasta que se sume su filtro en `filtrosDeAmbiente`, así no quedan fuera sin aviso.
- A considerar: la exportación arma la respuesta en memoria; con volúmenes grandes convendrá servirla como archivo (o en el almacén) en una tarea propia.
- Revisión: la herramienta para lanzar subagentes no estuvo disponible en esta sesión; la revisión de código y seguridad (roles `revisor-codigo` y `revisor-seguridad`) se hizo en la sesión, sobre autorización por recurso (alta, lectura, edición, vínculo de documentos y exportación), inyección (identificadores de tabla validados por `@crm/db`, valores parametrizados), datos reservados y errores. Sin hallazgos críticos ni altos. No hay pantallas: no aplica e2e.
- Verificación: `DATABASE_URL=postgres://crm:crm@localhost:5432/crm_t1_54 pnpm verificar` en verde: 219 archivos de test, 2090 tests.

