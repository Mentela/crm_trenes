---
id: T1-356
titulo: Bienes: la verificación del inventario detecta el PDF de un acta o una comunicación ya asentada que se borró y se volvió a subir
etapa: 1
modulo: modulos/bienes
estado: lista
depende: [T1-299, T1-354]
requisitos: [REQ-BIE-006]
requiere_humano: true
---

## Objetivo

Seguimiento de la revisión de la PR #386 (T1-354, 2026-12-18), hallazgo alto. La conciliación de PDF del acta (`modulos/bienes/src/aplicacion/conciliacionDePdfsDelActa.ts`) solo mira las intenciones que no terminaron: una intención ya `asentada` no la vuelve a mirar ninguna corrida. Si después alguien borra el PDF del acta del inventario inicial (o la constancia de una comunicación de su huella) y lo vuelve a subir con los mismos bytes, la verificación del inventario (`pruebaDelInventario` y `leerArchivos`, `modulos/bienes/src/aplicacion/actaDelInventario.ts:626` y `:725`) lee el objeto vigente con `almacen.leer`, que verifica el SHA-256, y lo da por bueno: compara la huella, no la versión. La marca de borrado queda escondida debajo de la versión nueva.

El acta del inventario inicial y la comunicación de su huella tienen efecto legal: el inventario firmado acompaña el Acta de TdP (contrato 5.4.2) y la huella se comunica por medio fehaciente (contrato 34.3; [ADR 0017](../../docs/adr/0017-firma-y-huella-de-las-actas.md)). Una re-subida que no se detecta es una manipulación del acta sin rastro en la verificación: es el riesgo legal real de la re-subida.

## Criterio de aceptación

- **La verificación compara la versión, no solo la huella.** Para el PDF del acta (`archivo_version`) y para cada constancia de comunicación (`constancia_version`), la verificación del inventario compara la versión vigente de la clave con la registrada en la fila (contrato 5.4.2 y 34.3; ADR 0017). Otra versión vigente, aunque la huella coincida, da la comprobación como no coincidente, con el motivo en la respuesta.
- **Mira el historial de la clave.** Con `versionesDe` (`@crm/archivos`), una marca de borrado u otras versiones además de la registrada son una manipulación: la comprobación no coincide y queda una alerta (log `error`, sin datos personales) y la auditoría de la verificación con el historial (versiones, marcas y fechas; sin el contenido).
- **Más de 100 versiones** (el tope vigente de `versionesDe`, T1-315/T1-316): la comprobación no coincide y alerta; no se pagina ni se reintenta. Mientras [T1-357](T1-357-archivos-pasar-el-tope-de-versiones-de-versionesde-lanza-un-error-con-codigo-propio.md) no esté integrada, se reconoce como lo hace hoy la conciliación (T1-354); si ya está, por su código.
- **Un acta sana sigue verificando bien:** una sola versión, sin marcas, la registrada; un almacén caído sigue dando lo que da hoy (no se confunde con una manipulación).
- **Tests `REQ-BIE-006`** que fallan sin el arreglo, contra el MinIO de los tests: acta asentada con su PDF borrado y vuelto a subir con los mismos bytes (la verificación no coincide); lo mismo con la constancia de una comunicación; un acta sana coincide; la alerta y la auditoría del historial.
- Si hace falta esquema, migración nueva (no se editan las existentes). `modulos/bienes/SPEC.md` al día. Ningún test existente se afloja. `pnpm verificar` en verde.

## Fuentes

- Revisión de la PR #386 (T1-354), 2026-12-18, hallazgo alto; Notas de T1-354 en `origin/tarea/T1-354` («Para otra tarea», punto b).
- Contrato 5.4.2 y 34.3; [ADR 0017](../../docs/adr/0017-firma-y-huella-de-las-actas.md); REQ-BIE-006.
- Código en `origin/desarrollo` (`3b84186`): `modulos/bienes/src/aplicacion/actaDelInventario.ts` (`pruebaDelInventario`, `leerArchivos`) y `conciliacionDePdfsDelActa.ts`; `plataforma/archivos/src/almacen.ts` (`versionesDe`, `:348`).

## Notas

- Creada el 2026-12-18 por [T1-355](T1-355-plan-seguimientos-de-las-pr-375-a-389.md). Humana por el efecto legal (ADR 0017), como T1-299 y T1-354.
- **Bloqueada hasta integrar T1-354 (PR #386).** Se desbloquea al integrar la #386: el plan siguiente suma T1-354 a `depende` y la pasa a `lista` (recordatorio en `plan/handoff-cierre.md`, sección e). Está `bloqueada` y no solo con esta nota para que `pnpm tareas` y el orquestador no la ofrezcan antes: T1-299 ya está hecha. Esa PR trae la lectura del historial en la conciliación y el reconocimiento del tope de versiones: conviene reusar ese criterio y no duplicarlo. No está en `depende` porque el archivo de T1-354 todavía no existe en `desarrollo` (lo crea su propia PR) y `herramientas/tareas.mjs` rechaza una dependencia inexistente; por eso depende de T1-299, la tarea de la conciliación ya integrada. Cuando la #386 se integre, sumar T1-354 a `depende`.
