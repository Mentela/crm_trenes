---
id: T1-403
titulo: API: con una marca que no se puede leer no arranca en ningún modo
etapa: 1
modulo: apps/api
estado: hecha
depende: [T1-385, T1-402]
requisitos: []
requiere_humano: true
---

## Objetivo

Desde [T1-385](T1-385-api-en-produccion-no-arranca-sobre-una-base-sin-la-marca-de-produccion.md), fuera de producción la API sigue si la marca existe y no la puede leer (42501). Alcanza con que `NODE_ENV` esté mal y la marca de producción se haya creado sin los permisos para que migre la base de producción. El control tiene que fallar cerrado.

## Criterio de aceptación

- Fuera de producción, si la marca existe y no se puede leer, la API no arranca y no migra. El mensaje dice qué permiso falta y cómo darlo.
- Sin la marca sigue arrancando, como hoy.
- Una base cargada con [T1-402](T1-402-datos-de-prueba-la-aplicacion-puede-leer-la-marca-de-pruebas.md) arranca en desarrollo. Un test por caso; ninguno existente se afloja.
- `apps/api/README.md` al día. `pnpm verificar` en verde.

## Notas

- **Sensible:** cambia el arranque. Lo pidió la sesión de revisión en la PR #424, 2026-12-24.
- **Sumado al criterio por la sesión de revisión, 2026-12-24:** (1) se actualizan los textos que dejan de valer: el comentario de `rechazarBaseDeProduccion` en `apps/api/src/marcaDeProduccion.ts`, el mensaje de 42501 («así queda una base con datos de prueba») y `apps/api/README.md`; (2) el error por marca ilegible fuera de producción dice cómo salir: repetir la carga con la misma semilla o, si la marca es de otro dueño, que él dé los dos permisos (`USAGE` del esquema y `SELECT` de la tabla).
- **Plan:** (1) tests de cada caso en `apps/api/src/arranque.test.ts`; (2) `rechazarBaseDeProduccion` deja de seguir con 42501; (3) textos, README y `docs/arquitectura.md`.
- **Hecho (2026-12-24).** Fuera de producción, si la marca está y `crm_app` no la puede leer, la API no arranca ni migra: lanza `MarcaIlegibleFueraDeProduccion`, con los permisos que faltan y las dos salidas. Sin la marca o con `entorno=pruebas` legible sigue como antes. En producción no cambia qué bases se rechazan; cambia una frase del mensaje de permisos.
- **Antes de actualizar hay que repetir la carga en las bases de prueba viejas**, con la misma semilla: las cargadas antes de T1-402 tienen la marca sin permisos, y con esta versión la API no arranca sobre ellas.
- **Tests existentes que cambiaron**, los dos en `apps/api/src/arranque.test.ts`:
  - «fuera de producción, una base de pruebas arranca sin avisar aunque crm_app no pueda leer la marca» exigía que arrancara, justo lo que esta tarea cierra. Lo reemplaza «fuera de producción, con la marca entorno=… y crm_app sin …», que exige que no arranque, que no migre y que diga cómo salir, con `USAGE` y con `SELECT` quitados. Que una base de pruebas arranque sin avisar lo exige ahora «una base con datos de prueba, con la marca legible, migra y arranca sin avisar».
  - «en producción, sobre una base con datos de prueba, que crm_app no puede leer…» exigía el texto «Así queda una base con datos de prueba: revisá primero DATABASE_URL»; ahora exige «Puede ser una base con datos de prueba: revisá primero DATABASE_URL». Lo demás que exige no cambió.
- **Probado a mano con la carga real:** sobre una base propia, `admitirBase` de `apps/datos-de-prueba` creó la marca; sin los permisos, el proceso de la API salió con el error y sin migrar; al repetir la admisión con la misma semilla, migró y escuchó. Se corrió solo la admisión, no la carga de los sucesos ni de los demás datos. En los tests, la base cargada se arma con el SQL del README y el migrador como dueño: la API no puede depender de ese paquete.
- **Sin cambiar:** una marca vacía (la tabla está, sin filas) frena producción y no frena fuera de producción, como antes; el criterio no la nombra. El párrafo de T1-385 en `docs/arquitectura.md` dice que fuera de producción no se mira la marca; como solo se pueden agregar líneas, lo corrige el párrafo siguiente.
- **Verificación local:** lint, tipos, límites, trazabilidad y todos los tests de `apps/api`. La corrida completa con cobertura queda para el CI.
- **Revisión:** la de código, con la skill `code-review` en contexto aparte y en su nivel más bajo, sin hallazgos. La de seguridad la hizo la misma sesión que escribió el código, con la lista del rol `revisor-seguridad`, sin hallazgos: no había forma de lanzar subagentes.

## Para la revisión final

- **Tema:** 8. Identidad y permisos de la base. Es el más cercano: no hay un tema para el arranque de la API.
- **Prioridad:** alta
- **Qué cambió:** fuera de producción, la API ya no arranca ni migra si la marca de la base existe y `crm_app` no la puede leer; antes seguía. En `apps/api/src/arranque.test.ts` cambiaron dos tests existentes: uno exigía que arrancara en ese caso y ahora se exige lo contrario; el otro exigía «Así queda una base con datos de prueba» en el mensaje de producción y ahora exige «Puede ser una base con datos de prueba».
- **Por qué es sensible:** cambia el arranque de la API. Sin esto, un `NODE_ENV` mal escrito y una marca de producción creada sin permisos alcanzaban para migrar la base de producción (REQ-PLA-003).
- **Qué mirar:** ¿se repitió la carga, con la misma semilla, en todas las bases de prueba cargadas antes de T1-402 antes de actualizar la API?
- **Si está mal:** la API de esa base de prueba sale con error al arrancar, sin migrar ni escribir, y el mensaje dice qué hacer: repetir la carga con la misma semilla o, si la marca es de otro dueño, que él dé los dos permisos.
