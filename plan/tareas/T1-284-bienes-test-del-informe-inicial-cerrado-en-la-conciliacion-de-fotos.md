---
id: T1-284
titulo: Bienes: test del control «informe inicial de la línea cerrado» de la conciliación de fotos, que hoy ningún caso alcanza
etapa: 1
modulo: modulos/bienes
estado: hecha
depende: [T1-206]
requisitos: [REQ-BIE-005]
requiere_humano: true
---

## Objetivo

Seguimiento de la revisión de la PR #294 (T1-206): un control con efecto legal sin test.

En `origin/desarrollo` (`139e0eb`, la #294 integrada; el código de bienes es el de `ce7e262`), antes de asentar una foto, `motivoParaNoAsentar` (`modulos/bienes/src/aplicacion/conciliacionDeFotos.ts`, líneas 146 a 158) toma el candado de la línea con `candadoDelInformeSinEsperar` (`src/aplicacion/observaciones.ts`, líneas 117 a 127) y llama a `exigirObservableConCandado` (líneas 347 a 357), que controla dos cosas en este orden: si el bien entró a un informe cerrado (`lineaDelInformeCerrado`, líneas 337 a 345) y si el informe inicial de la línea **actual** del bien está cerrado (`exigirInformeAbierto(cerrado, bien.linea)`, con el `cerrado` que leyó `candadoDelInformeSinEsperar`). Los dos dan el mismo código, `informe-inicial-cerrado` (`src/dominio/observacion.ts`, línea 240, en `exigirInformeAbierto`, línea 237): contrato 6.3.5, cerrado el informe conjunto no se puede observar el estado de los bienes transferidos.

Los dos casos con ese motivo del test «controles de la observación antes de asentar la foto» (`conciliacionDeFotos.test.ts`, líneas 437 a 523; los casos en 501 y 502) insertan el bien en `bienes.bienes_de_informe_conjunto`, así que cortan en `lineaDelInformeCerrado` y nunca llegan al segundo control: si se borrara `exigirInformeAbierto(cerrado, bien.linea)`, o `candadoDelInformeSinEsperar` devolviera siempre `false`, los tests seguirían en verde. Tampoco hay test del camino `ocupado` (otra transacción tiene el candado de la línea: la foto sigue `pendiente`, líneas 149 y 150 y 269).

## Criterio de aceptación

- Test con `REQ-BIE-005` en el título, contra PostgreSQL y MinIO reales: una pendiente con el archivo en el almacén (huella correcta), cuyo bien es transferido y **no** está en `bienes_de_informe_conjunto`, y cuyo informe inicial de la línea actual del bien está cerrado (fila en `bienes.informes_conjuntos` de esa empresa y esa línea, sin el bien), queda `fallida` con `motivo: "informe-inicial-cerrado"` y la versión encontrada en la auditoría, sin `observacion-ampliada`. Se usa una empresa y una línea que no comparta con los otros tests (como el caso de la línea 441, con `USUARIOS.otraEmpresa`).
- El test falla si se saca `exigirInformeAbierto(cerrado, bien.linea)` de `exigirObservableConCandado` o si `candadoDelInformeSinEsperar` no lee el informe (la PR deja escrito que se probó la mutación).
- Test con `REQ-BIE-005` en el título del camino `ocupado`: con el candado de la línea tomado por otra transacción abierta (`pg_advisory_xact_lock(hashtextextended(<clave del candado>, 0))`, la misma clave que `candadoDelInforme`), la corrida deja la foto `pendiente`, sin auditoría ni evento; al soltar el candado, la corrida siguiente la concilia.
- Solo tests nuevos: ningún test existente cambia ni se afloja, y no cambia código de `src/` (si el test muestra un defecto, el arreglo va en la misma tarea con su explicación en la PR).
- `pnpm verificar` pasa.

## Fuentes

- Revisión de la PR #294 (T1-206), sesión del 2026-12-14.
- REQ-BIE-005; contrato 6.3.5 (el que cita `exigirInformeAbierto`, `src/dominio/observacion.ts:234` y `:245`, y los comentarios de `candadoDelInforme` y `exigirObservableConCandado`).
- `origin/desarrollo` (`139e0eb`, la #294 integrada; el código de bienes es el de `ce7e262`): `src/aplicacion/conciliacionDeFotos.ts` (líneas 146 a 158 y 267 a 277), `src/aplicacion/observaciones.ts` (líneas 108 a 127 y 337 a 357), `src/dominio/observacion.ts` (líneas 233 a 247) y `src/aplicacion/conciliacionDeFotos.test.ts` (líneas 437 a 523).

## Notas

- Creada el 2026-12-14 por [T1-282](T1-282-plan-seguimientos-de-la-revision-de-294-295-y-297.md). El camino `ocupado` sin test se vio al preparar la tarea; va acá porque es el mismo control (el candado contra el cierre del informe).
- **Humana:** prueba un control con efecto legal (contrato 6.3.5) de T1-206, que era humana. Ninguna tarea automática depende de esta. T1-206 ya está hecha en `desarrollo` (#294, `139e0eb`), así que la dependencia está cumplida.
- La #294 se integró sin estos tests: las líneas citadas son las de `desarrollo`.
- Toca el mismo archivo de test que [T1-285](T1-285-bienes-la-conciliacion-de-fotos-exige-retencion-compliance-y-el-tipo-de-la-intencion.md): conviene tomarlas en serie.
- **Plan (2026-12-15):** dos tests nuevos en `src/aplicacion/conciliacionDeFotos.test.ts`, dentro de «controles de la observación antes de asentar la foto», sin tocar `src/` ni los tests existentes.
- **Hecho (2026-12-15):**
  - `REQ-BIE-005: … cuyo informe inicial de la línea actual se cerró no se asienta…`: bien transferido de la concesionaria en Urquiza (empresa y línea que ningún otro test del archivo usa), informe cerrado de esa empresa y línea sin el bien (se comprueba que no está en `bienes_de_informe_conjunto`); la foto queda `fallida` con `motivo: "informe-inicial-cerrado"` y la versión encontrada, sin `observacion-ampliada`. `bienes: 1` porque la base exige un informe con al menos un bien (`informes_conjuntos_bienes_check`).
  - `REQ-BIE-005: con el candado del informe de la línea tomado por otra transacción…`: Belgrano de la otra empresa (informe abierto); con `pg_advisory_xact_lock(hashtextextended('bienes.informe-conjunto/otra-concesionaria/belgrano', 0))` tomado en otra transacción, la corrida deja la foto `pendiente` (en `resultado.pendientes`) sin auditoría ni evento; suelto el candado, la corrida siguiente la guarda con una auditoría `guardar-fotos` y un evento.
  - Mutaciones probadas (cada una deja en rojo el test indicado y nada más; se revirtieron): sacar `exigirInformeAbierto(cerrado, bien.linea)` de `exigirObservableConCandado` → falla el primero; `candadoDelInformeSinEsperar` devolviendo `false` sin leer el informe → falla el primero; `candadoDelInformeSinEsperar` leyendo el informe aunque no tome el candado (nunca `null`) → falla el del camino `ocupado`.
  - No apareció ningún defecto: no cambia código de `src/`. REQ-BIE-005 ya estaba `hecho`.
