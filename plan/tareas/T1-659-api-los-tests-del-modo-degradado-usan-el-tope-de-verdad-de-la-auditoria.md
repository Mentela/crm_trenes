---
id: T1-659
titulo: API: los tests del modo degradado usan el tope de verdad de la auditoría
etapa: 1
modulo: apps/api
estado: lista
depende: [T1-640, T1-646]
requisitos: []
requiere_humano: true
---

## Objetivo

Los tests de [T1-646](T1-646-api-prioridad-alta-un-cambio-del-modo-degradado-sin-auditar-queda-en-la-cola.md) simulan el límite de 2 segundos de la auditoría, porque [T1-640](T1-640-auditoria-prioridad-alta-tope-general-de-espera-de-la-cabeza.md) todavía no estaba. Con las dos integradas, se prueba con el límite de verdad.

## Criterio de aceptación

- Se borran `topeDeLaAuditoria.test-utils.ts` y `topeEnElProceso.test-utils.ts`, y los tests usan el límite de verdad.
- El test «si la auditoría no se libera nunca» simula un tope de 1 s. Con 2 s se sube su `topeDeCierreMs`, y los tiempos que comprueba, lo necesario para que entre el segundo intento. **Siguen siendo tres intentos.**
- La comprobación de que el mensaje de un error no llega al log se conserva con otro caso.
- La nota y la PR nombran cada número que cambia y por qué.
- Los asserts existentes no se aflojan. `pnpm verificar` en verde.

## Fuentes

- `apps/api/src/modoDegradadoConAuditoriaOcupada.test.ts`

## Notas

- No va en la PR #641, que es del módulo de auditoría: cada PR toca un solo módulo.
- **Sensible, prioridad media.** Al cerrarla lleva la sección «Para la revisión final»: tema 11 (Asserts cambiados en tests existentes).
- Acordada con la sesión de revisión, 2026-12-30.
