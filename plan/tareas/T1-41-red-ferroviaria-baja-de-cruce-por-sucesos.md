---
id: T1-41
titulo: Red ferroviaria: baja del cruce irregular que cierra sucesos, por suscripción al evento
etapa: 1
modulo: modulos/red-ferroviaria
estado: en-curso
depende: [T1-11, T1-25]
requisitos: [REQ-RED-014]
requiere_humano: false
---

## Objetivo

Dar de baja con fecha el cruce irregular cuando sucesos informa su cierre, conservando su historia. Red-ferroviaria es maestro y no importa a sucesos: se suscribe al evento por su nombre y lo valida con un esquema propio (ADR 0009 §3).

## Criterio de aceptación

- Un suscriptor de `sucesos.cruce_irregular_cerrado` (forma tomada del `SPEC.md` de sucesos) da de baja el cruce con la fecha y la referencia del suceso, y sale del listado de exposición.
- El suscriptor da de baja solo si el PaN del `cruceId` está en la línea, el ramal y el **mismo km** del cierre (igualdad exacta, pendiente de validar con el asesor). Si `paso.km` difiere del `km` del cierre, rechaza con motivo propio `cruce-en-otro-km` al registro de errores y no da de baja. Test con otro PaN vigente del mismo ramal en otro km (el cierre apunta a él y no se da de baja).
- El suscriptor es idempotente y tolera campos de más; un mensaje que no valida va al registro de errores sin tirar el worker.
- El paquete no importa `@crm/sucesos` en ninguna forma (test o revisión de imports).
- El suscriptor se suma a `suscriptores` de `src/worker.ts`, que `apps/worker` ya registra.
- Pasa REQ-RED-014 a `Estado: hecho` (es la última tarea del grafo que lo cubre; antes: T1-11), con al menos un test que lo nombra en el título.

## Fuentes

- [ADR 0009](../../docs/adr/0009-modulo-red-y-consultas-entre-modulos.md) §3
- [ADR 0003](../../docs/adr/0003-eventos-outbox-pg-boss.md)
- [plan/requisitos/RED.md](../requisitos/RED.md)
- `modulos/sucesos/SPEC.md`

## Notas

- **Criterio de km sumado por T1-119 (2026-11-30)**, según la revisión de la PR #141: la implementación de la PR #133 (rama `tarea/T1-41`) solo compara línea y ramal (`cruce-de-otro-ramal`) y no mira `cierre.km`, así que un cierre con el `cruceId` de otro PaN del mismo ramal en otro km daba de baja el PaN equivocado. La PR #133 tiene que sumar la comparación de km, el motivo `cruce-en-otro-km` y su test antes de integrarse. Así se cierra la ventana de baja sin validar hasta que llegue T1-118 (validación del lado de sucesos).
- **Estado `en-curso` puesto por T1-119 (2026-11-30), a propósito, para que la PR #133 no se integre sin el km.** La #133 pasa esta línea de `lista` a `hecha`; esta PR la pasa de `lista` a `en-curso`, así que, una vez integrada esta, la #133 choca en el frontmatter y hay que rehacerla sobre `desarrollo`, con el criterio de km a la vista. Al rehacerla: sumar la comparación `paso.km` contra `cierre.km`, el motivo `cruce-en-otro-km` y el test con otro PaN vigente del mismo ramal en otro km, y recién entonces dejar `estado: hecha`. Si la #133 se cierra sin integrar, la tarea vuelve a `lista`. Además se dejó un comentario en la PR #133 con el mismo pedido.
- Creada por T0-30 (planificación de la etapa 1).
- **Desbloqueada por T1-104 (2026-11-30):** el alcance se amplía a `apps/worker/src/composicion.test.ts`, solo para actualizar las dos expectativas que fijan la lista compuesta de suscriptores (línea 44) y el conteo del log de arranque (línea 155). Fundamento: buenas prácticas, los dos lados del contrato cambian en la misma PR (mismo criterio que T1-86). Se parte de `git cherry-pick t1-41-implementacion` si la etiqueta existe en el repositorio local; si no, se rehace según el plan de abajo.
- **Bloqueada (T1-41):** `pnpm verificar` no puede quedar en verde tocando solo `modulos/red-ferroviaria`. Sumar el suscriptor a `suscriptores` de `src/worker.ts` (lo pide el criterio de aceptación) rompe `apps/worker/src/composicion.test.ts`, que fija la lista compuesta: espera `["ambiente.incidentes-desde-sucesos"]` y recibe `["red-ferroviaria.baja-por-cierre-de-cruce", "ambiente.incidentes-desde-sucesos"]` (línea 44), y espera `suscriptores: 1` en el log de arranque (línea 155; ahora son 2). Es un archivo de `apps/worker`, fuera del alcance de la tarea. Para destrabar: una tarea de `apps/worker` (o permiso para tocarlo en esta) que actualice esas dos expectativas, y después rehacer esta tarea. No hace falta ninguna decisión de arquitectura: no hay ADR nuevo.
- La implementación completa quedó fuera de la PR (una tarea bloqueada lleva solo este archivo) en el commit local `34babca`, con la etiqueta local `t1-41-implementacion` en el repositorio de la máquina donde corrió el agente (no se pusheó): se puede recuperar con `git cherry-pick t1-41-implementacion` una vez actualizado `apps/worker/src/composicion.test.ts`. Con ese cambio, `modulos/red-ferroviaria` (74 archivos de test, incluidos los nuevos) pasa entero contra la base; lo único rojo de `pnpm verificar` era `composicion.test.ts`. El commit también pasa `REQ-RED-014` a `Estado: hecho` y suma el ejemplo del patrón en `docs/arquitectura.md`.
- En ese commit, `src/http/plugin.test.ts` del módulo cambia su caso «el worker recibe las listas de suscriptores y tareas del módulo, vacías por ahora»: afirmaba un estado provisorio que esta tarea termina (ahora la lista tiene el suscriptor de la baja). No es aflojarlo: sigue fijando la lista exacta.
- Plan (T1-41): 1) lector tolerante puro de `sucesos.cruce-irregular-cerrado` v1 y la baja que pide (`src/dominio/cierreDeCruce.ts`); 2) migración `0013-bajas-por-cierre-de-cruce.sql` con la referencia del suceso (`bajas_por_cierre_de_cruce`, una por suceso) y el registro de errores (`mensajes_rechazados`); 3) caso de uso `bajaPorCierreDeCruce` (`src/aplicacion/cierreDeCruce.ts`) que reusa `darDeBajaPasoANivel`; 4) suscriptor en `src/worker.ts`; 5) test de que el paquete no importa a sucesos ni a otros consumidores (`src/sinCiclos.test.ts`).
- Qué hace (en `34babca`): el suscriptor `red-ferroviaria.baja-por-cierre-de-cruce` da de baja el PaN del `cruceId` desde el día del cierre en Argentina, con acto «Cierre del cruce irregular del suceso <número> (acta <documento>)» y un fundamento que cita SO-PE-001 V.3.3.4 y el suceso (siempre, porque el worker puede procesarlo días después y la baja sería retroactiva); autor `sistema:red-ferroviaria.baja-por-cierre-de-cruce`. Conserva la historia (lo hace `darDeBajaPasoANivel`) y el PaN sale del listado de exposición desde esa fecha. Idempotente por suceso (candado consultivo y única por `suceso_id`), además de la recepción por evento de la plataforma.
- Registro de errores: lo que no valida o no se puede aplicar va a `red_ferroviaria.mensajes_rechazados` (una vez por evento, sin los datos del evento, que siguen en el outbox) con motivo `no-valida`, `version-desconocida`, `sin-cruce`, `cruce-inexistente`, `cruce-de-otro-ramal` o `baja-rechazada`, y el handler termina bien. La baja corre en un savepoint para que un rechazo del dominio no deje nada escrito; un error de la base se propaga y el worker reintenta. `mensajesRechazados(conexion, { eventoId?, limite? })` lo lee; no hay ruta HTTP ni pantalla para revisarlo (otra tarea, si se pide).
- Decisiones: con `cruceId` null (sucesos no relevó el PaN) no se busca por ramal y km, porque elegir un PaN por cercanía sería una regla sin artículo: queda como `sin-cruce` para darlo de baja a mano. Una versión del evento distinta de la 1 también se registra (`version-desconocida`) para que se note que el suscriptor tiene que migrar; mientras sucesos publique las dos versiones, cada evento v2 deja una fila.
- Fuera del módulo (pendiente de una persona): `herramientas/limites.mjs` todavía no controla los ciclos entre módulos (ADR 0009 §3); mientras tanto lo cubre `src/sinCiclos.test.ts`.
- Revisión: la sesión no tenía herramienta para lanzar subagentes; se revisó en la misma sesión con los roles `revisor-codigo` y `revisor-seguridad` (sin hallazgos graves; la FK de `bajas_por_cierre_de_cruce` a `pasos_a_nivel` se sacó porque cambiaba el error del TRUNCATE que prueba `src/db/pasosANivel.test.ts`, como las demás tablas hijas del PaN).
