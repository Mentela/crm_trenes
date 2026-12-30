---
id: T1-654
titulo: Observabilidad: la salida del log es una sola para la API y el worker
etapa: 1
modulo: plataforma/observabilidad
estado: lista
depende: [T1-636]
requisitos: []
requiere_humano: true
---

## Objetivo

[T1-636](T1-636-api-con-el-disco-del-log-lleno-el-arranque-termina-con-1.md) arregló en la API cómo se escribe el log cuando quien lo lee está atrasado, murió o el disco está lleno. El worker tiene la misma falla (`apps/worker/src/fallasDelProceso.ts:21`). La salida pasa al paquete común, así hay un solo código. **Va antes de producción.**

## Criterio de aceptación

- `@crm/observabilidad` exporta la salida del log y la última línea de un proceso que termina, con todo lo que quedó en T1-636: no se pierden líneas con un lector al día, no junta lo pendiente en un solo texto, avisa una vez si el lector muere, un solo plazo en total y la cuenta de lo descartado.
- Los tests de esas reglas vienen con ella. No cambia nada en `apps/`: la API sigue con la suya hasta que otra tarea la cambie por esta.
- Los asserts existentes no se aflojan. `pnpm verificar` en verde.

## Fuentes

- Ley 25.326, arts. 4 y 9; `apps/api/src/salidaDelLog.ts`

## Notas

- **Sensible, prioridad media.** Al cerrarla lleva la sección «Para la revisión final»: tema 3 (Datos personales y reservados).
- Después la usa [T1-635](T1-635-worker-con-el-disco-del-log-lleno-el-arranque-termina-con-1.md) en el worker, y [T1-655](T1-655-api-una-segunda-senal-no-corta-el-apagado-sin-dejar-la-causa.md) en la API.
- Decidida por la sesión de revisión en la PR #644, 2026-12-30.
