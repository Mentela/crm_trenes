---
id: T1-455
titulo: Sucesos: prioridad alta: reservar el contenido de los documentos en las exportaciones
etapa: 1
modulo: modulos/sucesos
estado: hecha
depende: [T1-359]
requisitos: [REQ-SUC-016, REQ-SUC-017]
requiere_humano: true
---

## Objetivo

El contenido de los documentos no reservados sale completo en `contenidos_de_documentos.json`, también sin `incluirReservados`. Los formularios /02 y /05 llevan los nombres y los legajos del personal, y la constancia de escribano, su nombre: son los mismos datos que [T1-359](T1-359-sucesos-el-expediente-para-la-autoridad-reserva-los-textos-y-datos-personales-que-faltan.md) reserva en las tablas. **Tiene que estar antes del primer expediente real que se entregue a una autoridad y de la primera exportación general con datos reales.**

## Criterio de aceptación

- Sin `incluirReservados` en el expediente, o sin el rol en la exportación general, los valores del contenido salen «[reservado]». Tampoco sale su huella ni la de sus firmas.
- Siguen saliendo el tipo, la versión, las claves del contenido, las fechas y los firmantes. El manifiesto verifica sobre lo que sale.
- Con `incluirReservados` (o con el rol, en la general), sale completo, con sus huellas.
- Los tests que hoy exigen el contenido completo pasan a exigirlo en ese caso, sin asserts más débiles, y la PR los nombra.
- Un test con el contenido de los formularios /02 y /05 comprueba que ningún nombre ni legajo sale en ningún archivo del paquete. `SPEC.md` al día. `pnpm verificar` en verde.

## Fuentes

- Ley 25.326, arts. 4 y 10; PETG, 06-221 y 06-224; REQ-SUC-016 y REQ-SUC-017.

## Notas

- **Sensible, prioridad alta:** datos personales que salen de la empresa.
- Pedida por la sesión de revisión en la PR #464, 2026-12-24. Ya salía así desde T1-75.
- **Implementada (2026-12-25), solo en `modulos/sucesos`.** Plan seguido, con TDD: tests en rojo (los formularios /02 y /05 y la constancia de escribano, cargados y firmados por la API), la regla en el dominio, las dos exportaciones y la documentación.
  1. `reservarContenidoDeDocumento` (`src/dominio/exportacion.ts`) deja las claves y reemplaza cada valor por «[reservado]»; el nulo queda nulo. `escribirContenidos` la aplica sin `incluirReservados` en el expediente, tenga o no el rol quien exporta, y sin el rol en la general.
  2. Las huellas de `versiones_de_documento` y de `firmas_de_documento` pasaron de `COLUMNAS_PUBLICAS` a `HUELLAS_DE_TEXTOS_RESERVADOS`: son el SHA-256 del contenido, y uno corto se recupera probando candidatos.
  3. La huella de `contenidos_de_documentos.json` en el manifiesto, en la respuesta y en la auditoría es la del archivo que sale.
- **Lo que no cambia:** los documentos reservados (informe /03 y denuncia) salen solo en el expediente con `incluirReservados`; en la exportación general no salen ni con el rol, como antes.
- **Sin cumplir o a la vista:**
  - Las claves del contenido salen, como pide el criterio. La API acepta cualquier clave en minúsculas, así que quien la llame directo podría escribir un nombre en una clave. No se validó contra los campos de cada formulario: esos campos no están definidos en el módulo.
  - Los archivos de las evidencias siguen saliendo completos en el expediente (decisión del 2026-12-25).
  - La exportación completa del final de la concesión (ADR 0015, `apps/worker/src/exportacion`) no pasa por esta regla: sin los reservados deja afuera la columna `contenido`, pero lleva la huella de las versiones y de las firmas, y los textos libres del módulo. Es de otro paquete: hace falta otra tarea si se quiere la misma regla ahí.
- **Asserts existentes que cambiaron:**
  - `src/http/exportacionDeDocumentos.test.ts`, expediente sin el rol: exigía `hecho`, `mecanica` y `causas` del acta completos; ahora exige las mismas claves con «[reservado]» y que ni el hecho ni la mecánica aparezcan en el paquete. Lo que exigía antes pasó, igual de completo, al test con `incluirReservados: true`.
  - El mismo archivo, exportación general: exigía el `hecho` completo sin el rol; ahora lo exige completo con el rol, y sin él las tres claves de cada acta con «[reservado]».
  - `src/dominio/exportacion.test.ts`: la lista exacta de `HUELLAS_DE_TEXTOS_RESERVADOS` tenía cuatro tablas; ahora exige esas cuatro y las dos de los documentos.
- **Requisitos:** REQ-SUC-017 sigue `en-curso` (falta el historial de auditoría, T1-188). REQ-SUC-016 ya estaba `hecho`.
- **Cruce con T1-72 (PR #454, abierta):** toca el mismo archivo `columnasDeLaExportacion.ts` en otras líneas. Lo que se dijo en T1-359 sobre clasificar sus columnas sigue igual.
- **Verificación:** con la base real, por separado y con código de salida 0: `pnpm lint`, `pnpm -r --workspace-concurrency=1 typecheck`, `pnpm limites`, `pnpm trazabilidad` y Vitest sobre `modulos/sucesos` y `modulos/exportacion` (115 archivos, 1505 tests). La corrida completa con cobertura queda para el CI. Sin pantallas tocadas, no se corrió Playwright.
- **Revisión:** la sesión no tenía herramienta de subagentes; la revisión de código y de seguridad la hizo el mismo agente sobre el diff. Después lo leyeron los dos revisores del plugin en contexto limpio: ningún hallazgo alto; se corrigieron la frase de la SPEC sobre las claves y la lista de documentos de la revisión final.

## Para la revisión final

- **Tema:** 3. Datos personales y reservados
- **Prioridad:** alta
- **Qué cambió:** lo escrito en los documentos del expediente (formularios /02, /04 y /05, actas, relevamiento, constancia de escribano e informe conjunto final con el operador, con sus causas, responsables y medidas) sale como «[reservado]» en el expediente para una autoridad si no se piden los datos reservados, y en la exportación general si quien exporta no tiene ese rol. Tampoco salen su huella ni la de sus firmas. Antes salían completos. Cambiaron asserts en dos archivos de tests: `src/http/exportacionDeDocumentos.test.ts` exigía el acta completa sin el rol y ahora la exige reservada sin él y completa con él; `src/dominio/exportacion.test.ts` exigía cuatro tablas con huella reservada y ahora exige esas cuatro y las dos de los documentos.
- **Por qué es sensible:** esos formularios llevan los nombres y los legajos del personal (Ley 25.326) y el paquete sale de la empresa. Si se reserva de más, la autoridad puede leerlo como una omisión (técnico 8.4.2 y contrato 7.6.4.2).
- **Qué mirar:** ¿está bien que una autoridad que recibe el expediente sin los datos reservados vea qué documentos hay, qué campos tienen, cuándo se cargaron y quién los firmó, pero ningún valor, ni siquiera la causa o el número de tren del formulario, ni las causas, los responsables y las medidas del informe conjunto final?
- **Si está mal:** se elige qué campos de cada formulario salen en `reservarContenidoDeDocumento`, de `modulos/sucesos/src/dominio/exportacion.ts`. No hay datos que migrar: lo guardado no cambia, y un expediente ya entregado se puede volver a exportar. Lo que ya salió completo de una exportación anterior no se puede recuperar.
