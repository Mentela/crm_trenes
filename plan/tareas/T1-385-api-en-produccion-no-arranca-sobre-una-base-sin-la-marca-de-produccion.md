---
id: T1-385
titulo: API: en producción no arranca sobre una base sin la marca de producción
etapa: 1
modulo: apps/api
estado: hecha
depende: [T1-375]
requisitos: []
requiere_humano: true
---

## Objetivo

El comando de datos de prueba ([T1-375](T1-375-datos-de-prueba-paquete-y-carga-de-la-red-y-los-sucesos.md)) se niega a cargar en una base con la marca `entorno=produccion`. Pero nada comprueba que esa marca exista. Si el despliegue no la crea antes de migrar, una base de producción recién creada, vista por un túnel, no se distingue de una local, y podrían quedar accidentes falsos en la auditoría que lee la CNRT. Tampoco hay nada que impida abrir producción sobre una base con datos de prueba.

## Criterio de aceptación

- Con `NODE_ENV=production`, antes de escuchar, la API lee la marca: la tabla `datos_de_prueba.marca` que define `apps/datos-de-prueba/src/base.ts` (una sola fila; `entorno` es `pruebas` o `produccion`).
- No arranca, y sale con un error que dice qué falta sin mostrar credenciales, si: la marca no está; dice `pruebas`; o no se la puede leer. Un test por caso, con el proceso real, como los de `arranque.test.ts`.
- Con `entorno=produccion` arranca igual que hoy.
- Fuera de producción no la mira: ni la exige ni avisa.
- La lee con la credencial de la aplicación (`crm_app`). Los permisos que necesita (`USAGE` del esquema y `SELECT` de la tabla) los da quien crea la marca: el mensaje de error lo dice.
- La API no depende de `@crm/datos-de-prueba` (hay un test que lo prohíbe): la consulta se escribe acá.
- **No choca con el modo degradado del STC:** una falla de la marca frena el arranque; una del STC, no ([ADR 0019](../../docs/adr/0019-modo-degradado-del-stc-en-el-arranque.md)).
- `docs/arquitectura.md` o el README de la API dice qué SQL crea la marca y cuándo: antes de la primera migración.
- Los tests que hoy arrancan en modo producción crean la marca en su base; ningún assert se afloja. `pnpm verificar` en verde.

## Notas

- **Sensible, prioridad alta:** cambia el arranque de la API, y sin la marca producción no abre.
- Crear la marca en el despliegue es de Lorenzo (`infra/`): [handoff](../handoff-cierre.md), sección c. **Tiene que estar antes de desplegar esta tarea.**
- El worker tiene el mismo hueco: [T1-386](T1-386-worker-en-produccion-no-arranca-sobre-una-base-sin-la-marca-de-produccion.md).
- **Plan:** (1) tests con el proceso real, uno por caso; (2) `apps/api/src/marcaDeProduccion.ts`, llamado al principio de la rama de producción de `prepararEsquema`; (3) el SQL en `apps/api/README.md` y la línea en `docs/arquitectura.md`.
- **Hecho (2026-12-24).** En producción la API lee la marca como `crm_app` antes de mirar las migraciones, evaluar el STC o escuchar. Va primera por dos motivos: con la base equivocada, el mensaje de las migraciones diría que la migren, y la evaluación del STC escribe en la auditoría. No arranca si la tabla no está, está vacía, no dice `produccion`, `crm_app` no tiene permiso, la base no responde o `DATABASE_URL` está mal formada. El mensaje no lleva la cadena de conexión.
- **El SQL documentado es el probado:** los tests crean la marca con el bloque de `apps/api/README.md` (`marcarBase`), y el caso que arranca la crea antes de migrar. Los permisos son para `crm_app`; `crm_worker` es miembro de `crm_app` con herencia, y T1-386 decide si los pide aparte.
- **Tests existentes:** los de `arranque.test.ts` que arrancan en modo producción ahora crean la marca en su base. Ningún assert cambió. Ningún test de otro paquete arranca la API en modo producción: `apps/api/src/exportacionDePuntaAPunta.test.ts:115` arranca el worker, no la API, y lo va a tener que mirar T1-386.
- **Sin control:** la definición de la tabla está en `apps/datos-de-prueba/src/base.ts` y en el README de la API; ningún test compara las dos. La API solo usa la columna `entorno`.
- **Pendiente, fuera de esta tarea:** nadie crea la marca todavía. Hasta que el despliegue la cree, la API de producción no abre.
- **Revisión:** la hizo el mismo agente que implementó, con los roles de código y de seguridad del plugin, porque en la sesión no se podían lanzar subagentes. Encontró un problema, corregido con su test: con la clave sin escapar en `DATABASE_URL`, el arranque salía con «Invalid URL» a secas. Una revisión independiente posterior encontró que, contra una base con datos de prueba real, el mensaje mandaba a dar permisos en vez de avisar que podía ser esa base: la carga crea la marca sin permisos para `crm_app`. Corregido con su test.
- **Más de lo que pedía el criterio** (revisión de la PR #424): el criterio dice «fuera de producción no la mira», y ahora la mira para no arrancar ni migrar sobre una base marcada `produccion`. Si la marca no está o `crm_app` no la puede leer, sigue: la de producción se crea con sus permisos en la misma transacción. Un test comprueba además que `crm_app` no puede cambiar la marca.

## Para la revisión final

- **Tema:** 8. Identidad y permisos de la base. Es el más cercano: no hay un tema para el arranque de la API.
- **Prioridad:** alta
- **Qué cambió:** en producción, la API no arranca si la base no tiene la marca `entorno=produccion` (tabla `datos_de_prueba.marca`), si dice `pruebas` o si no la puede leer. Fuera de producción solo rechaza una base marcada `entorno=produccion`, antes de migrar: sin eso, un `NODE_ENV` ausente o mal escrito migraba la base de producción. En `apps/api/src/arranque.test.ts`, los tests que arrancan en producción ahora crean la marca antes; ningún assert existente cambió.
- **Por qué es sensible:** cambia el arranque de la API. Sin la marca, producción no abre, tampoco una que hoy esté funcionando y se reinicie con esta versión. La marca evita que se abra al público una base con accidentes ficticios en la auditoría que lee la CNRT (técnico 9.1.4, REQ-PLA-003).
- **Qué mirar:** ¿el procedimiento de despliegue crea la marca, con los permisos para `crm_app`, antes de la primera migración y antes de desplegar esta versión? El SQL está en `apps/api/README.md`.
- **Si está mal:** la API de producción sale con error al arrancar y el mensaje dice qué falta. Se corre el SQL del README como administrador de la base y se vuelve a arrancar. Si la base dice `pruebas`, no se cambia la marca: se usa otra base.
