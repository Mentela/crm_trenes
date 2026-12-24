---
id: T1-419
titulo: Red ferroviaria: prioridad alta: corregir los datos de un paso a nivel y de una obra de arte
etapa: 1
modulo: modulos/red-ferroviaria
estado: hecha
depende: [T1-379]
requisitos: [REQ-RED-013, REQ-RED-014, REQ-RED-033]
requiere_humano: true
---

## Objetivo

[T1-379](T1-379-red-ferroviaria-rutas-de-carga-inicial-y-correccion-de-atributos.md) corrige la protección, la zona urbana y las señales de un paso a nivel. No corrige su km ni los datos que trae el anexo (denominación, provincia, tipo, carácter), ni nada de una obra de arte: la base no les guarda versiones y pisarlos perdería la historia. Un dato completado a mano tampoco se puede volver a cambiar. **Tiene que estar antes de la primera toma de posesión** (condición de la sesión de revisión para la PR #442): ese día se congela el inventario, y un error que no se corrigió antes queda en la línea de base.

## Criterio de aceptación

- Se pueden corregir el km, la denominación, la provincia, el tipo y el carácter de un paso a nivel, también los que se completaron a mano, y los datos de una obra de arte que trae el listado, con su km.
- La condición legal de un paso (autorizado con su antecedente, no autorizado o sin dato) tiene su ruta. Ya guarda versiones: se usa `cambiarCondicionLegalDePasoANivel`. El listado de exposición a la multa refleja la corrección.
- La corrección distingue dos casos. «Estaba mal cargado»: con motivo, vale desde el principio de la versión equivocada. «Cambió tal día»: con fecha, vale desde ese día.
- Nada se pisa ni se borra. Queda registrado qué decía antes, quién lo cambió, cuándo y por qué. La lectura a una fecha anterior a un cambio sigue dando lo que regía ese día, con test.
- El texto que imprime el anexo se conserva. Volver a importar el mismo listado no deshace la corrección ni duplica la fila.
- Escribe solo el rol `concesionario`, con alcance sobre la línea o el ramal; la AC, la CNRT y los demás roles solo leen (403). Motivo obligatorio (422 si falta). No hay ruta `DELETE`.
- El inventario congelado con el acta no cambia, con test.
- Un km que pasa al otro lado de un límite de la concesión es un cambio de extensión: 422.
- Tests por ruta atendidos con `crm_app`; auditoría y outbox en la misma transacción; OpenAPI y `SPEC.md` al día. `pnpm verificar` en verde.

## Fuentes

- Contrato 5.4.2, 6.1.4 a 6.1.6 y 9.6.7; anexo IV 5.3.3 (paso vehicular no autorizado sin acciones legales iniciadas: 10.000 UP); REQ-RED-013, REQ-RED-014 y REQ-RED-033.

## Notas

- **Sensible, prioridad alta:** el tipo y la autorización de un paso deciden si se expone a la multa.
- Pedida por la sesión de revisión en la PR #442, 2026-12-24. Si no entra en una PR, se parte en pasos a nivel y obras de arte.
- **Plan y alcance.** Entraron los pasos a nivel y la ruta de la condición legal. **Las obras de arte quedaron afuera**: tampoco guardan versiones y sus datos los leen otros casos de uso, así que juntas no entraban en una PR revisable. Se hizo en este orden: tabla, reglas puras, lectura a una fecha en todos los que leen, casos de uso y rutas, documentación.
- **Tarea propuesta, prioridad alta, antes de la primera toma de posesión:** «Red ferroviaria: corregir los datos y el km de una obra de arte», con los mismos dos casos y el patrón de `0021-correcciones-de-pasos-a-nivel.sql`. Hasta entonces un error en una obra de arte queda en el inventario congelado. No se creó el archivo de la tarea.
- **Hecho:** `POST /red/correcciones/datos-de-pasos-a-nivel` y `POST /red/correcciones/condicion-legal-de-pasos-a-nivel`. La fila cargada no se toca: cada corrección se agrega en `correcciones_de_pasos_a_nivel`. Leen el valor que regía en la fecha: el listado y su filtro por km, el listado para relevar, los cercanos (uno y en lote), el paso por id, la exposición a la multa, la autoridad vial, los elementos del inventario, el cierre de cruce y la baja.
- **Reglas agregadas en casos de uso que ya existían:** la autoridad vial no se asigna si el paso es peatonal algún día desde que regiría (antes se miraba un solo tipo); la baja de un paso tiene que ser posterior al inicio de sus datos corregidos; el cierre de un cruce compara el km que regía el día del cierre.
- **Qué no cumple la condición legal.** Con la tabla actual rige solo desde un día posterior al inicio de la vigente: si se cargó mal desde el 1 de febrero, el 1 de febrero queda mal, y no se puede volver a «sin dato». El criterio de «mal cargado desde el principio» se cumple para el km y los datos del anexo, no para la condición legal ni para la protección, la zona urbana y las señales. Falta decidir si se le agrega una tabla de correcciones; se propone sumarlo a la tarea de las obras de arte o abrir otra.
- **Límites conocidos.** Un paso dado de baja no se corrige (422), como en las demás correcciones. Un paso cargado por error más allá de un límite de la concesión tampoco se trae por acá (422 `cambio-de-extension`). Un listado se reconoce por los datos del anexo y por los últimos corregidos: otro archivo que traiga un valor intermedio, de entre dos correcciones, cargaría el paso de nuevo. La repetición con otro paso se mira el día en que empieza la corrección y hoy, no los días del medio.
- **Migración 0021 sin la 0020** (la 0020 es de la PR #456, T1-421): se corrió el migrador sin la 0020 y aplicó la 0021 después de la 0019; al agregar la 0020, la aplicó sola. No exige numeración corrida.
- **Verificación local:** lint, tipos (con `--workspace-concurrency=1`), límites, trazabilidad y los tests de `modulos/red-ferroviaria`, `plataforma/red`, `modulos/sucesos`, `apps/api` y `apps/datos-de-prueba` (230 archivos, 3204 tests), en verde. La corrida completa con cobertura queda para el CI. No se tocó ninguna pantalla y no se corrió e2e.
- **Revisión:** en esa sesión no había herramienta para lanzar revisores aparte. Los roles de código y de seguridad los aplicó el mismo agente que escribió el cambio, así que falta una mirada independiente.
- **Assert cambiado:** `modulos/red-ferroviaria/src/http/cargaInicial.test.ts`, la lista exacta de rutas que escriben. Antes exigía 16; ahora exige esas 16 y las dos nuevas.

## Para la revisión final

- **Tema:** 1. Actas, inventario inicial y escudo del 9.6.7
- **Prioridad:** alta
- **Qué cambió:** El concesionario puede corregir el km, la denominación, la provincia, el tipo y el carácter de un paso a nivel, y registrar o cambiar su condición legal, siempre con motivo. En los datos del paso elige entre «estaba mal cargado», que vale desde el principio, y «cambió tal día», que vale desde ese día. Lo que decía antes queda guardado. Las obras de arte quedaron afuera. En `modulos/red-ferroviaria/src/http/cargaInicial.test.ts`, la lista de rutas que escriben exigía 16 y ahora exige esas 16 y las dos nuevas.
- **Por qué es sensible:** El tipo y la condición legal deciden si el paso se expone a la multa del anexo IV 5.3.3 (10.000 UP por paso no autorizado sin acciones legales iniciadas). «Mal cargado» cambia también lo que se lee para fechas pasadas. Lo que no se corrija antes del Acta de TdP queda en el inventario congelado.
- **Qué mirar:** ¿Alcanza con que la condición legal se corrija desde un día posterior al inicio de la vigente, aunque ese primer día quede con el valor equivocado, o tiene que poder corregirse desde el principio como el tipo y el km?
- **Si está mal:** Un paso puede figurar expuesto a la multa en días en que no lo estaba, o al revés. Se arregla con otra tarea que le agregue correcciones a la condición legal; no se pierde nada de lo registrado.
