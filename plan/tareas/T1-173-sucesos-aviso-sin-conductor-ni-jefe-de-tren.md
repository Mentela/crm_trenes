---
id: T1-173
titulo: Sucesos: el alta acepta conductor y jefe de tren nulos, como los manda la pantalla del aviso nuevo
etapa: 1
modulo: modulos/sucesos
estado: hecha
depende: []
requisitos: [REQ-SUC-001]
requiere_humano: false
---

## Objetivo

Hoy no se puede registrar desde la pantalla un aviso sin conductor o sin jefe de tren. `cuerpoDelAviso` (`modulos/sucesos/src/web/modelo.ts`) manda `conductor: null` y `jefeTren: null` cuando el campo queda vacío, y el esquema `persona` de `POST /sucesos` (`modulos/sucesos/src/http/esquemasDeSucesos.ts`) solo acepta un objeto: la API responde 400 (`/conductor must be object`). Lo encontró la revisión de la PR #185 (T1-132), porque la API de prueba del e2e sí aceptaba `null` y el journey daba un falso verde.

## Criterio de aceptación

- `POST /sucesos` acepta `conductor` y `jefeTren` como objeto, ausentes o `null`, y `null` vale lo mismo que ausente: no se guarda ninguna fila de persona reservada (Ley 25.326) y el alta no da 400. «Conductor y jefe de tren» es uno de los once datos mínimos (REQ-SUC-001; contrato 24.3.1): con `null`, el dato queda listado como faltante en el suceso, igual que si se omite, y sigue frenando el pase a «informado» mientras falte sin «no aplica» con fundamento (el faltante tiene multa, anexo IV 5.2). OpenAPI al día (`type: ["object", "null"]` o `anyOf` con `null`, sin aflojar `additionalProperties: false` del objeto).
- Si en algún otro endpoint del módulo se reusa el esquema `persona` con la misma semántica (actualización del suceso, por ejemplo), recibe el mismo trato; si no, queda igual.
- Tests HTTP con REQ-SUC-001 en el título: alta con `conductor: null` y `jefeTren: null` responde 201, no guarda persona y deja «conductor y jefe de tren» entre los faltantes del suceso (igual que omitirlos), que siguen frenando el pase a «informado»; alta con objeto sigue guardándola; un objeto con una propiedad extra sigue dando 400. Un test de `cuerpoDelAviso` + esquema (validar el cuerpo que arma la pantalla con un formulario sin conductor contra el esquema de la ruta) para que no vuelvan a divergir.
- Ningún test existente se edita para que pase. `pnpm verificar` pasa.

## Fuentes

- Revisión de la PR #185 (T1-132), 2026-12-01, hallazgo alto.
- Contrato 24.3.1; Ley 25.326; [plan/requisitos/SUC.md](../requisitos/SUC.md) (REQ-SUC-001).

## Notas

- Creada por T1-165 (2026-12-01). Se elige aceptar `null` en la API (y no solo cambiar la pantalla) porque es lo más robusto para cualquier cliente y es reversible.
- Desbloquea la PR #185 (T1-132): con esto integrado, la API de prueba de `apps/web` responde 400 ante una persona que no sea objeto ni `null` ni ausente, igual que la real.
- Hecha (2026-12-01). El esquema `persona` de `modulos/sucesos/src/http/esquemasDeSucesos.ts` pasa a `type: ["object", "null"]` con `additionalProperties: false`; lo usan `POST /sucesos` y `PATCH /sucesos/:id` (los dos comparten `datosDeSuceso`), así que ambos lo aceptan y el OpenAPI lo publica. El caso de uso ya trataba `null` como ausente (`personaONula`): en el alta no se guarda fila en `personas_del_suceso` y el dato «conductor» queda entre los faltantes; en la edición `null` no borra la persona cargada (igual que omitirla).
- Tests nuevos en `modulos/sucesos/src/http/personasDelAviso.test.ts` (REQ-SUC-001): alta con `null` = alta sin los campos (201, sin personas, «conductor» faltante); con `null` no se informa hasta marcar «no aplica» con fundamento; con objeto se sigue guardando; un valor que no es objeto ni `null` da 400; edición con `null` no borra; el cuerpo de `cuerpoDelAviso` con el formulario sin conductor pasa el esquema real de la ruta (y con conductor guarda las dos personas); OpenAPI con `["object", "null"]` y `additionalProperties: false`. Ningún test existente se editó.
- Diferencia con el criterio: «un objeto con una propiedad extra sigue dando 400» no era cierto antes ni ahora. La API valida con el ajv por omisión de Fastify (`removeAdditional: true`), que descarta lo no declarado en vez de rechazarlo (es lo que prueba «la empresa sale del usuario autenticado, nunca del cuerpo»). Se mantuvo `additionalProperties: false` y el test verifica que una propiedad extra (`documento`, `contacto`) no llega a guardarse. Rechazarla con 400 sería cambiar la configuración de ajv de `apps/api` (fuera del alcance; afecta a todas las rutas): si se quiere, otra tarea. Ojo con la API de prueba de `apps/web` (T1-132): debería descartar la propiedad extra, no responder 400, para imitar a la real.
- Verificación: `pnpm verificar` en verde (379 archivos, 3628 tests). Sin pantallas tocadas: no hay e2e. Revisión hecha en la misma sesión (sin subagentes disponibles en este entorno): sin hallazgos críticos ni altos.
