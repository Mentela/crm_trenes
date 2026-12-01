---
id: T1-173
titulo: Sucesos: el alta acepta conductor y jefe de tren nulos, como los manda la pantalla del aviso nuevo
etapa: 1
modulo: modulos/sucesos
estado: lista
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
