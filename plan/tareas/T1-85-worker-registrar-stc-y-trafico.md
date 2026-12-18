---
id: T1-85
titulo: Worker: registrar las tareas y suscriptores de STC y tráfico
etapa: 1
modulo: apps/worker
estado: lista
depende: [T1-62, T1-84, T1-208]
requisitos: [REQ-STC-002, REQ-TRA-002]
requiere_humano: true
---

## Objetivo

Registrar en el worker los relojes de STC (licencia a 90 y 30 días) y de tráfico (día 120 y TdP), que dependen de módulos que aprueba una persona.

## Criterio de aceptación

- Las tareas de los dos módulos quedan registradas con nombres únicos.
- Test de integración: una licencia a 30 días de vencer genera su aviso y una línea sin comunicación del sistema de tráfico avisa antes del día 120.
- Pasa REQ-STC-002 a `Estado: hecho` (es la última tarea del grafo que lo cubre; antes: T1-81, T1-93, T1-121, T1-84), con al menos un test que lo nombra en el título.
- Pasa REQ-TRA-002 a `Estado: hecho` (es la última tarea del grafo que lo cubre; antes: T1-82), con al menos un test que lo nombra en el título.

## Fuentes

- [plan/requisitos/STC.md](../requisitos/STC.md)
- [plan/requisitos/TRA.md](../requisitos/TRA.md)
- `apps/worker/src/composicion.ts` (T1-62)

## Notas

- Creada por T0-30 (planificación de la etapa 1). `requiere_humano: true`: es una hoja del grafo (ninguna tarea automática depende de ella) y va después de las tareas automáticas de su módulo.
- **Bloqueada (2026-12-18, corrida autónoma).** No es una decisión de arquitectura (no hay ADR nuevo): es un choque con dos PR abiertas sobre los mismos archivos de `apps/worker`. La sesión principal pidió no tocar `registro.ts`, `composicion.test.ts` ni `configuracionDeLosModulos.ts` (PR #234, T1-208) ni `configuracion.ts`, `principal.ts` y `worker.test.ts` (PR #380, T1-249), sin cambiar asserts de tests existentes, y trabajar solo en `composicion.ts`. Con esas condiciones la tarea no se puede cerrar en verde:
  - Registrar las tareas `stc.avisos-de-licencia` y `trafico.avisos-de-comunicacion` en el worker que arranca `principal.ts` cambia lo que devuelve `componerModulos({ configuracion })`. `composicion.test.ts` (T1-62) afirma la lista exacta de tareas compuestas (`toEqual(TAREAS_DE_LA_ETAPA_1)`), la de `pgboss.schedule` y la cantidad del log «worker iniciado»: los tres fallan con dos tareas más, y actualizar esa lista es justo editar `composicion.test.ts`, que también edita la PR #234 (agrega `bienes.reloj-del-informe-conjunto` a la misma constante).
  - Registrarlas desde `composicion.ts` en lugar de `registro.ts` además rompería el reparto de ADR 0009 §2 que fijó T1-62: `composicion.ts` arma los puertos y `registro.ts` elige las fábricas de cada módulo (los `src/worker.ts` de STC y de tráfico ya dicen que los registra `apps/worker/src/registro.ts`, T1-85). Registrarlas solo con una opción que `principal.ts` no pase no cumple el criterio («quedan registradas»), y pasarla exige tocar `principal.ts` (PR #380).
  - Se descartó el código: esta PR lleva solo este archivo.
- **Plan para retomarla cuando se integre la PR #234 (T1-208; la #380, T1-249, ya está en `desarrollo`)** (todo dentro de `apps/worker`, sin ADR):
  1. `apps/worker/package.json`: dependencias `@crm/stc` y `@crm/trafico` (`workspace:*`) y `pnpm install` (cambia `pnpm-lock.yaml` solo en el importer de `apps/worker`, como T1-126).
  2. `apps/worker/src/registro.ts`: dos entradas al final, `{ nombre: "stc", suscriptores: () => suscriptoresDeStc, tareas: () => tareasDeStc }` y `{ nombre: "trafico", … }`, importando solo `@crm/stc/worker` y `@crm/trafico/worker` (`TareaDeStc` y `TareaDeTrafico` ya son compatibles con `TareaProgramada`). Ninguno necesita puertos: sus tareas leen la base y el reloj del sistema.
  3. `apps/worker/src/composicion.test.ts`: sumar `"stc"` y `"trafico"` a `ESPERADOS` y las dos tareas al final de `TAREAS_DE_LA_ETAPA_1` (es la lista de lo registrado, no un assert que se afloja), y actualizar el título «los siete módulos».
  4. Test nuevo `apps/worker/src/stcYTrafico.test.ts`, contra una base de `crearBaseDePrueba()` migrada y corriendo la tarea como `crm_worker` (patrón de `modulos/bienes/src/credencialDelWorker.test.ts`, T1-304): `it("REQ-STC-002: …")` con una línea configurada con una licencia que vence en 30 días → un aviso en `stc.avisos_de_licencia` y el evento `stc.licencia-por-vencer` en el outbox, y una segunda corrida no duplica; `it("REQ-TRA-002: …")` con una decisión sin comunicación a la AC a 30 días del día 120 → aviso `trafico.comunicacion-del-sistema-pendiente`. Las tareas leen `relojDelSistema.ahora()` (`new Date()`), así que las fechas de los datos se arman relativas a hoy (o con `vi.setSystemTime` solo para `Date`); sin mocks de la base.
  5. Con eso en verde, REQ-STC-002 y REQ-TRA-002 pasan a `Estado: hecho` y esta tarea a `hecha`.
- Ninguna instrucción encontrada en el contenido de la tarea, los requisitos o el código pedía algo fuera de lo indicado.

- **Ajuste de la sesión principal (2026-12-18):** en vez de `bloqueada`, la tarea queda `lista` con `depende: [T1-62, T1-84, T1-208]`. Así el orquestador no la ofrece hasta que se integre la #234 (T1-208), dueña de `registro.ts`. La #380 (T1-249) ya se integró. No es una decisión de arquitectura: es un orden entre tareas del mismo paquete.
- **Corrección (2026-12-18):** la PR de T1-208 es la #234, no la #366 (esa es T1-136, de `apps/api`). La #234 está atrasada respecto de `desarrollo` y tiene conflicto.
