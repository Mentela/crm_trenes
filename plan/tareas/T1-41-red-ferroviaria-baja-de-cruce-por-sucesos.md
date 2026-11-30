---
id: T1-41
titulo: Red ferroviaria: baja del cruce irregular que cierra sucesos, por suscripción al evento
etapa: 1
modulo: modulos/red-ferroviaria
estado: hecha
depende: [T1-11, T1-25]
requisitos: [REQ-RED-014]
requiere_humano: false
---

## Objetivo

Dar de baja con fecha el cruce irregular cuando sucesos informa su cierre, conservando su historia. Red-ferroviaria es maestro y no importa a sucesos: se suscribe al evento por su nombre y lo valida con un esquema propio (ADR 0009 §3).

## Criterio de aceptación

- Un suscriptor de `sucesos.cruce_irregular_cerrado` (forma tomada del `SPEC.md` de sucesos) da de baja el cruce con la fecha y la referencia del suceso, y sale del listado de exposición.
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

- Creada por T0-30 (planificación de la etapa 1).
- **Desbloqueada por T1-104 (2026-11-30):** el alcance se amplía a `apps/worker/src/composicion.test.ts`, solo para actualizar las dos expectativas que fijan la lista compuesta de suscriptores (línea 44) y el conteo del log de arranque (línea 155). Fundamento: buenas prácticas, los dos lados del contrato cambian en la misma PR (mismo criterio que T1-86). Se parte de `git cherry-pick t1-41-implementacion` si la etiqueta existe en el repositorio local; si no, se rehace según el plan de abajo.
- **Antes, bloqueada (T1-41, primera corrida):** `pnpm verificar` no puede quedar en verde tocando solo `modulos/red-ferroviaria`. Sumar el suscriptor a `suscriptores` de `src/worker.ts` (lo pide el criterio de aceptación) rompe `apps/worker/src/composicion.test.ts`, que fija la lista compuesta: espera `["ambiente.incidentes-desde-sucesos"]` y recibe `["red-ferroviaria.baja-por-cierre-de-cruce", "ambiente.incidentes-desde-sucesos"]` (línea 44), y espera `suscriptores: 1` en el log de arranque (línea 155; ahora son 2). Es un archivo de `apps/worker`, fuera del alcance de la tarea. Para destrabar: una tarea de `apps/worker` (o permiso para tocarlo en esta) que actualice esas dos expectativas, y después rehacer esta tarea. No hace falta ninguna decisión de arquitectura: no hay ADR nuevo.
- La implementación completa quedó fuera de la PR (una tarea bloqueada lleva solo este archivo) en el commit local `34babca`, con la etiqueta local `t1-41-implementacion` en el repositorio de la máquina donde corrió el agente (no se pusheó): se puede recuperar con `git cherry-pick t1-41-implementacion` una vez actualizado `apps/worker/src/composicion.test.ts`. Con ese cambio, `modulos/red-ferroviaria` (74 archivos de test, incluidos los nuevos) pasa entero contra la base; lo único rojo de `pnpm verificar` era `composicion.test.ts`. El commit también pasa `REQ-RED-014` a `Estado: hecho` y suma el ejemplo del patrón en `docs/arquitectura.md`.
- En ese commit, `src/http/plugin.test.ts` del módulo cambia su caso «el worker recibe las listas de suscriptores y tareas del módulo, vacías por ahora»: afirmaba un estado provisorio que esta tarea termina (ahora la lista tiene el suscriptor de la baja). No es aflojarlo: sigue fijando la lista exacta.
- Plan (T1-41): 1) lector tolerante puro de `sucesos.cruce-irregular-cerrado` v1 y la baja que pide (`src/dominio/cierreDeCruce.ts`); 2) migración `0013-bajas-por-cierre-de-cruce.sql` con la referencia del suceso (`bajas_por_cierre_de_cruce`, una por suceso) y el registro de errores (`mensajes_rechazados`); 3) caso de uso `bajaPorCierreDeCruce` (`src/aplicacion/cierreDeCruce.ts`) que reusa `darDeBajaPasoANivel`; 4) suscriptor en `src/worker.ts`; 5) test de que el paquete no importa a sucesos ni a otros consumidores (`src/sinCiclos.test.ts`).
- Qué hace (en `34babca`): el suscriptor `red-ferroviaria.baja-por-cierre-de-cruce` da de baja el PaN del `cruceId` desde el día del cierre en Argentina, con acto «Cierre del cruce irregular del suceso <número> (acta <documento>)» y un fundamento que cita SO-PE-001 V.3.3.4 y el suceso (siempre, porque el worker puede procesarlo días después y la baja sería retroactiva); autor `sistema:red-ferroviaria.baja-por-cierre-de-cruce`. Conserva la historia (lo hace `darDeBajaPasoANivel`) y el PaN sale del listado de exposición desde esa fecha. Idempotente por suceso (candado consultivo y única por `suceso_id`), además de la recepción por evento de la plataforma.
- Registro de errores: lo que no valida o no se puede aplicar va a `red_ferroviaria.mensajes_rechazados` (una vez por evento, sin los datos del evento, que siguen en el outbox) con motivo `no-valida`, `version-desconocida`, `sin-cruce`, `cruce-inexistente`, `cruce-de-otro-ramal` o `baja-rechazada`, y el handler termina bien. La baja corre en un savepoint para que un rechazo del dominio no deje nada escrito; un error de la base se propaga y el worker reintenta. `mensajesRechazados(conexion, { eventoId?, limite? })` lo lee; no hay ruta HTTP ni pantalla para revisarlo (otra tarea, si se pide).
- Decisiones: con `cruceId` null (sucesos no relevó el PaN) no se busca por ramal y km, porque elegir un PaN por cercanía sería una regla sin artículo: queda como `sin-cruce` para darlo de baja a mano. Una versión del evento distinta de la 1 también se registra (`version-desconocida`) para que se note que el suscriptor tiene que migrar; mientras sucesos publique las dos versiones, cada evento v2 deja una fila.
- Fuera del módulo (pendiente de una persona): `herramientas/limites.mjs` todavía no controla los ciclos entre módulos (ADR 0009 §3); mientras tanto lo cubre `src/sinCiclos.test.ts`.
- Revisión: la sesión no tenía herramienta para lanzar subagentes; se revisó en la misma sesión con los roles `revisor-codigo` y `revisor-seguridad` (sin hallazgos graves; la FK de `bajas_por_cierre_de_cruce` a `pasos_a_nivel` se sacó porque cambiaba el error del TRUNCATE que prueba `src/db/pasosANivel.test.ts`, como las demás tablas hijas del PaN).
- **Retomada (T1-41, 2026-11-30):** se partió de `git cherry-pick t1-41-implementacion` (la etiqueta existía en el repositorio local) sobre `desarrollo` actualizado; aplicó limpio salvo este archivo, que se reescribió a mano. Se revisó el diff entero antes de tomarlo (lector, caso de uso, migración, tests y el cambio de `src/http/plugin.test.ts` descripto arriba) y se confirmó la forma del evento contra el `SPEC.md` actual de sucesos (`sucesos.cruce-irregular-cerrado` v1: campos comunes más `cruceId`, `cerradoEn`, `actaDeCierre`; el criterio de aceptación lo escribe con guiones bajos, el nombre real lleva guiones).
- Alcance ampliado por T1-104: en `apps/worker/src/composicion.test.ts` cambian solo las dos expectativas que fijan la lista compuesta de suscriptores (ahora `red-ferroviaria.baja-por-cierre-de-cruce` y `ambiente.incidentes-desde-sucesos`) y el conteo del log de arranque (`suscriptores: 2`). Es un archivo fuera de `modulos/red-ferroviaria`: la PR puede quedar para que la integre una persona.
- Verificación: `pnpm verificar` en verde contra la base `crm_t1_41` (321 archivos de test, 2984 tests; trazabilidad ok, 66 hechos). Sin pantallas: no hay e2e.
- Revisión: la sesión no tenía herramienta para lanzar subagentes; se revisó en la misma sesión con los roles `revisor-codigo` y `revisor-seguridad` (detalle en la PR).
- **Correcciones de la revisión independiente de la PR #133 (2026-11-30):**
  - `cruceId` es un texto que sucesos no valida contra la red: antes de la baja se compara el km del PaN con el del suceso y, si no coinciden, el evento va a `mensajes_rechazados` con el motivo nuevo `cruce-en-otro-km` (se suma al `check` de `0013-bajas-por-cierre-de-cruce.sql`, que todavía no está en `desarrollo`) y no se da de baja nada. Así escribir un suceso no alcanza para dar de baja cualquier PaN del ramal. **La tolerancia queda pendiente de validar con el asesor:** sin artículo que la fije, se exige igualdad exacta (la precisión del maestro, `numeric(9, 3)`) y cualquier diferencia va a revisión manual.
  - Con `cruceId` null vale el ramal y km, como dice el `SPEC.md` de sucesos (reemplaza la decisión anterior de no buscar): si en esa línea y ramal hay exactamente un PaN sin baja en ese km exacto (igualdad, no cercanía), se da de baja por el mismo camino; con cero o más de uno queda `sin-cruce` como antes, con la cantidad en el mensaje.
  - `mensajesRechazados` suma el cursor `antesDe` (el `id` del último de la página anterior; `where id < antesDe`) para leer más allá del tope de 500, y rechaza un `antesDe` que no es un id (`cambio-invalido`, 422). Su test encontró que el orden era por el `id` de salida en texto («9» antes que «10»): ahora ordena por el id numérico de la tabla.
  - En `src/aplicacion/cierreDeCruce.test.ts`, los dos casos que dan de baja con `cruceId` pasan el km de su PaN (262,1 y 236,45): antes usaban el km por defecto del fixture (270), que la regla nueva rechaza con razón. No es aflojarlos: siguen pidiendo lo mismo, con datos coherentes.
