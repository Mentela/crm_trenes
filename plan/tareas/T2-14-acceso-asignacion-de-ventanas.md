---
id: T2-14
titulo: Acceso: asignación de ventanas con puntaje, algoritmo reproducible, antecedentes inalterables y fundamento obligatorio
etapa: 2
modulo: modulos/acceso
estado: lista
depende: [T2-06, T2-07, T2-92, T2-10, T2-93, T2-95]
requisitos: [REQ-ACC-009, REQ-ACC-010, REQ-ACC-011]
requiere_humano: false
---

## Objetivo

Asignar ventanas de capacidad con los criterios publicados antes de la recepción de cada solicitud, con un algoritmo reproducible cuyos antecedentes se conservan toda la concesión, y exigir fundamento a toda denegatoria, limitación o modificación. La notificación con constancia al operador es T2-56.

## Criterio de aceptación

- Se suscribe por nombre a `trafico.capacidad.calculada` (T2-10) con esquema propio (lector tolerante, ADR 0009 §3) y guarda la capacidad por tramo y franja.
- Una asignación no usa una versión de criterios publicada después de la recepción de la solicitud; cuando las solicitudes superan la capacidad de un tramo y franja, cada una recibe un puntaje por factor con los pesos de la versión aplicada y la asignación queda con el puntaje, la versión y el orden resultante (test REQ-ACC-009).
- Cada asignación guarda las entradas, la versión del algoritmo (huella del código y de los parámetros) y el resultado; volver a ejecutar esa versión con las mismas entradas da el mismo resultado; los antecedentes no se pueden modificar ni borrar (la base lo rechaza) y un usuario de la CNRT los consulta y exporta sin pedirlos (test REQ-ACC-010).
- Ninguna ruta de esta tarea le muestra capacidad no publicada a un operador, tampoco en los antecedentes ni en el fundamento. Los antecedentes con capacidad no publicada que leen la CNRT o la concesionaria se registran con `auditarConsultaNoPublicada` (tests).
- Rechazar, limitar o modificar una solicitud sin un fundamento que cite el factor, el criterio o la condición se rechaza; las decisiones con su fundamento se listan por operador y período (test REQ-ACC-011).
- Publica `acceso.ventana.asignada` (operador, vinculado sí o no, línea, ramal, km desde y hasta, franja, período, solicitud) documentado en `SPEC.md`, que usan tráfico (T2-18) y acceso en la neutralidad (T2-37).
- Toda escritura pasa por `src/aplicacion/` en una transacción que audita (`auditar`) y publica su evento en el outbox (`publicar`); cada evento nuevo queda en `SPEC.md` con nombre, versión y forma, y cada evento consumido con los campos que usa.
- Las tablas nuevas llevan `empresa_id` y, cuando aplica, `linea` y `ramal`, con índice; las de registros rechazan el DELETE (trigger) y guardan su fecha de conservación cuando el requisito la pide. Los cambios de esquema van en migraciones nuevas: una aplicada no se edita.
- Rutas con `config.permiso` y OpenAPI. Los listados filtran en SQL con `filtroDeAlcance` y las rutas por id cargan el recurso y llaman `exigir(usuario, accion, { tipo, id, empresa, linea, ramal })` antes de leer o escribir; el alta toma la empresa del usuario autenticado, nunca del cuerpo, y en una edición `empresa_id` no cambia y la ubicación nueva también pasa por `exigir`. Test de integración con un usuario de otra empresa que no ve nada ajeno en los listados y recibe 404 al leer o modificar por id.
- **Separación de funciones:** asignar ventanas, ejecutar el algoritmo y rechazar, limitar o modificar una solicitud exigen, en el caso de uso, el rol `concesionario` en `usuario.roles`, o `subcontratista` con el ramal en su alcance (REQ-ACC-030); `config.permiso` y `exigir` no distinguen roles, porque el operador también escribe (como T1-59). Un operador con la línea en su alcance recibe 403 al asignar, también para una solicitud suya, y no se publica `acceso.ventana.asignada`; un usuario designado como vinculado (T2-07) recibe 403 aunque tenga el rol `concesionario` (tests). La asignación guarda la empresa de quien asigna en `empresa_id` y la del operador en `operador_empresa_id` (de la solicitud, nunca del cuerpo), por la que el operador ve las suyas.
- Las reglas viven en `src/dominio/` como funciones puras que citan su artículo (`// Técnico 9.2: …`), con la hora y el calendario inyectados; los plazos usan `@crm/plazos` con el calendario de su cláusula. Los suscriptores escriben en la `trx` que reciben y son idempotentes por `evento.id`; los tests de integración corren contra la base real, sin mocks de la base.
- Pasa REQ-ACC-009 a `Estado: hecho` (es la última tarea del grafo que lo cubre; antes: T2-07), con al menos un test que lo nombra en el título.
- Pasa REQ-ACC-010 a `Estado: hecho`, con al menos un test que lo nombra en el título.
- Deja REQ-ACC-011 en `Estado: en-curso`, con sus tests nombrándolo: lo pasa a `hecho` T2-56.

## Fuentes

- [plan/requisitos/ACC.md](../requisitos/ACC.md)
- Contrato 7.2.4 y 7.2.6; técnico 5.4 a 5.6; anexo IV 5.2
- [ADR 0009](../../docs/adr/0009-modulo-red-y-consultas-entre-modulos.md) (puertos de consulta y suscripción por nombre)

## Notas

- Creada por T0-31 (planificación de la etapa 2).
- Ajustada por la sesión de revisión al partir T2-07, 2026-12-30: suma T2-92, que registra a los vinculados. **La capacidad que acceso guarda** no se le muestra a un vinculado antes de su publicación: el rechazo auditado va en T2-15, la primera que la muestra.
- Ajustada el 2026-12-30 por [T2-99](T2-99-plan-ajustar-las-tareas-por-el-adr-0025.md), por el [ADR 0025](../../docs/adr/0025-lectura-de-las-consultas-de-informacion-no-publicada.md), ya aceptado: suma T2-93 y T2-95, y dice qué capacidad no puede mostrar.
