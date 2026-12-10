---
id: T1-266
titulo: Tráfico: el test de avisos lee la auditoría con la conexión dueña, como las demás inspecciones
etapa: 1
modulo: modulos/trafico
estado: lista
depende: [T1-239]
requisitos: [REQ-TRA-002]
requiere_humano: true
---

## Objetivo

Seguimiento de la revisión de la PR #264 (T1-239), decidido por la sesión de revisión del 2026-12-10 por delegación de Lorenzo.

En `origin/tarea/T1-239` (`7f92697`), `modulos/trafico/src/aplicacion/avisos.test.ts` cuenta las filas de `auditoria.registro` (líneas 62 a 66) con `entorno.db`, la conexión de la aplicación (`crm_app`, `src/entorno.test-utils.ts`, líneas 67 y 68). El resto de las inspecciones de esa rama usan `entorno.dbDuena` (`avisos.test.ts`, línea 26; `src/http/decisiones.test.ts`, líneas 64, 72, 618 y 624), que el propio entorno documenta como la conexión para inspeccionar el outbox y la auditoría «para no depender de lo que la aplicación lee» (`entorno.test-utils.ts`, líneas 69 a 73).

## Criterio de aceptación

- En `modulos/trafico/src/aplicacion/avisos.test.ts`, la consulta de las líneas 62 a 66 se ejecuta con `entorno.dbDuena` en lugar de `entorno.db` (línea 65). Es el único cambio del archivo.
- No cambia ninguna línea de `expect`: `expect(rows[0]?.n).toBe(2)` (línea 67) y los demás quedan idénticos (comprobado con `git diff`: el único renglón cambiado es el argumento de `.execute(`).
- Los casos de uso y la tarea siguen corriendo con `entorno.db` (`crm_app`): no cambia ninguna llamada a `avisarComunicacionesPendientes`, `registrarDecision` ni `registrarComunicacion`.
- `pnpm verificar` pasa.

## Fuentes

- Revisión del 2026-12-10 de la PR #264 (T1-239); regla de delegación de Lorenzo (`plan/decisiones.md`).
- REQ-TRA-002; ADR 0011.
- Verificado contra `origin/tarea/T1-239` (`7f92697`): `modulos/trafico/src/aplicacion/avisos.test.ts` (líneas 22 a 27 y 62 a 67), `src/entorno.test-utils.ts` (líneas 65 a 78 y 112 a 118) y `src/http/decisiones.test.ts` (líneas 64, 72, 618 y 624).

## Notas

- Creada por T1-264 (2026-12-10).
- **Humana** por dependencia: depende de T1-239, que es humana, y T0-30 (instrucción 9) dice que las humanas son hojas: ninguna automática depende de ellas. El cambio en sí no toca ninguna línea de `expect` ni permisos, solo con qué conexión se inspecciona (verificado en `origin/tarea/T1-239`: la línea 65 es el argumento de `.execute(` y el `expect` está en la 67); el criterio es el mismo que tendría como automática.
- Se toma recién cuando T1-239 esté integrada y `hecha`: hasta entonces `avisos.test.ts` en `origin/desarrollo` no usa `dbDuena`. Si se prefiere, el mismo cambio se puede plegar en T1-239 antes de integrarla y esta tarea se cierra sin PR propia.
