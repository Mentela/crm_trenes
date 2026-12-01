---
id: T1-182
titulo: Auditoría: comprobar un registro de la cadena por su secuencia, con su contenido, sin leer el esquema auditoria
etapa: 1
modulo: plataforma/auditoria
estado: lista
depende: []
requisitos: [REQ-PLA-003]
requiere_humano: true
---

## Objetivo

La opción D del [ADR 0017](../../docs/adr/0017-firma-y-huella-de-las-actas.md) (Aceptada por delegación de Lorenzo, revisar al cierre) encadena en la auditoría la huella de cada acta con firma de partes y la de su comunicación fehaciente, y la verificación del acta compara contra ese registro. Encadenar ya se puede: `auditar` (`src/auditar.ts`) guarda cualquier `despues` y devuelve `secuencia` y `huella`. Lo que falta es comprobarlo después: un módulo no puede leer `auditoria.registro` (CLAUDE.md: nunca tablas de otro esquema; lo verifica `pnpm limites`), y `verificarCadena` (`src/verificar.ts`) recorre toda la cadena y solo devuelve si es íntegra, sin el contenido de un registro dado.

## Criterio de aceptación

- `@crm/auditoria` exporta una operación (por ejemplo `comprobarRegistro(db, { secuencia, huella }, { anclajes? })`) que devuelve el contenido del registro (actor, acción, recurso, `antes`, `despues`, `registradoEn`) y si sigue en la cadena con esa huella: la huella recalculada coincide, el enlace con el anterior también, y la cadena es íntegra hasta él (o hasta el último anclaje publicado anterior, si se pasan `anclajes`, como en `verificarCadena`). Resultado explícito: `coincide`, `huella-distinta`, `no-existe` o `cadena-rota` con el motivo; no lanza por un registro alterado.
- Lee en una foto consistente (REPEATABLE READ, como `verificarCadena`) y con lo que `crm_app` ya tiene (SELECT en `auditoria.registro`, `0003-dueno-propio.sql`); no da permisos nuevos ni cambia el registro.
- Tests de integración con REQ-PLA-003 en el título: un registro intacto coincide y devuelve su `despues`; un registro alterado saltando los triggers (como los tests actuales de `verificarCadena`) da `huella-distinta`; una secuencia inexistente da `no-existe`; un registro anterior alterado da `cadena-rota`; la cadena reescrita desde el registro y con la cabeza movida se detecta con un anclaje publicado.
- Documentar en `SPEC.md` del paquete el uso desde un módulo (guardar `secuencia` y `huella` de lo que devuelve `auditar` y comprobarlas después). Ningún test existente se afloja.

## Fuentes

- [ADR 0017](../../docs/adr/0017-firma-y-huella-de-las-actas.md), Decisión (opción D) y Consecuencias.
- Técnico 9.1.4 y 9.2.5; contrato 7.2.9.1 y 34.3; REQ-PLA-003.
- Código en `origin/desarrollo`: `plataforma/auditoria/src/auditar.ts`, `verificar.ts` (`verificarCadena`, `anclarCabeza`, `Anclaje`), `huella.ts`.

## Notas

- Creada por T1-181 (2026-12-01). `requiere_humano: true`: `plataforma/auditoria` la integra siempre una persona.
- La necesitan T1-167 y T1-175 (`modulos/bienes`). La comunicación fehaciente de la huella la registra el propio módulo con su constancia en el almacén; encadenarla usa `auditar` tal como está.
- `plataforma/archivos` no necesita tarea para A + D: `subir` ya acepta PDF, calcula el SHA-256 y bloquea en COMPLIANCE, y `leer` verifica la huella (verificado contra `origin/desarrollo`).
