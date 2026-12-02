---
id: T1-89
titulo: Sucesos: expediente sin carreras ni deadlocks entre ediciones, firmas y presentación, y presentación solo del concesionario
etapa: 1
modulo: modulos/sucesos
estado: hecha
depende: [T1-24]
requisitos: []
requiere_humano: false
---

## Objetivo

Cerrar lo que quedó de la revisión de la PR #86 (T1-24) en el expediente del suceso: ediciones, firmas y presentación simultáneas pueden pisarse o trabarse, un subcontratista puede presentar el expediente, y el operador no puede leer su propia firma.

## Criterio de aceptación

- `editarSuceso` y `registrarDocumento` toman sus bloqueos en el mismo orden (primero el suceso, después el expediente): dos pedidos simultáneos no terminan en un deadlock (40P01) ni en un 500 (test de integración con las dos operaciones en paralelo, repetido).
- `editarExpediente` y `presentarExpediente` leen el suceso con bloqueo (`for update`) dentro de la transacción: una reclasificación concurrente no deja presentar un expediente al que le falta un documento que la nueva clasificación exige (test REQ-SUC-008 con las dos operaciones en paralelo).
- `firmarDocumento` y `editarExpediente` no se pisan: una firma sobre una versión que una edición simultánea dejó de exigir o reemplazó responde 409 (test).
- **Separación de funciones:** presentar el expediente a Seguridad Operacional exige, en el caso de uso, el rol `concesionario` de la empresa del suceso; un subcontratista o un operador con el suceso en su alcance recibe 403 (test REQ-SUC-008).
- `leerFirma`: el usuario del operador que firmó como `operador` puede leer su propia firma (hoy recibe 404), sin ver nada más del suceso (test REQ-SUC-011).
- Toda escritura sigue pasando por `src/aplicacion/` en una transacción que audita y publica su evento; los cambios de esquema van en migraciones nuevas (una aplicada no se edita).
- Los tests de integración corren contra la base real, sin mocks de la base, y los que cubren un requisito lo nombran en el título.

## Fuentes

- [plan/requisitos/SUC.md](../requisitos/SUC.md) (REQ-SUC-008 y REQ-SUC-011, ya `hecho`: esta tarea no los reabre)
- Técnico 8.3.2 y 8.3.3; SO-PE-001 V.1.6 a V.1.11; SO-001 IV.4.5

## Notas

- Creada por la sesión de revisión el 2026-11-28 con lo que quedó pendiente al integrar la PR #86 (comentarios de revisión en la PR).

### Plan (2026-12-02, corrida autónoma)

1. Tests primero en `src/http/expedienteConcurrencia.test.ts`: la fila del suceso se bloquea desde otra conexión, los pedidos se encolan de a uno (`pg_blocking_pids`) y se suelta, así cada carrera se reproduce siempre (con el código anterior: 40P01 y 500, presentación de un expediente incompleto, firma que no espera a la edición).
2. Un solo orden de bloqueos para todo el expediente: suceso, expediente, documentos (`BloqueoDelSuceso` en `aplicacion/delSuceso.ts`).
3. Separación de funciones en el dominio (`validarQuienPresenta`) y lectura de la firma propia del operador.

### Hecho (2026-12-02)

- `sucesoAutorizado` acepta un bloqueo: `actualizar` (FOR UPDATE) en `editarExpediente`, `presentarExpediente` y `cerrarCruceIrregular`; `compartir` (FOR KEY SHARE) en `registrarDocumento`. `corregirDocumento` y `firmarDocumento` bloquean suceso y expediente (`bloquearParaAgregar`) antes del documento. `editarSuceso` ya bloqueaba suceso y después expediente.
- `firmarDocumento` compara la versión del expediente que vio con la que tiene bloqueada: si una edición la cambió en el medio, 409 («El expediente cambió mientras firmabas»). Con la firma primero, la edición sigue respondiendo 409 (el operador ya firmó). Una corrección simultánea sigue dando 409 por versión no vigente (corregido en la revisión de la PR #229: con estos bloqueos esto no era cierto, ver abajo).
- `presentarExpediente` exige el rol `concesionario` de la empresa del suceso (`validarQuienPresenta`, `dominio/expediente.ts`): subcontratista u operador con el suceso en su alcance, 403.
- `leerFirma`: el usuario que firmó por el operador lee su propia firma, con el mismo alcance con que llega al acta; la del concesionario, el suceso y el expediente le siguen dando 404.
- Fuera de los criterios, mismo defecto: `cerrarCruceIrregular` (`aplicacion/pasoANivel.ts`) bloqueaba el expediente antes que el suceso y se trababa con `editarSuceso` (40P01, reproducido en el test). Ahora bloquea el suceso primero.
- Test existente ajustado (no aflojado): en `http/expediente.test.ts` («con la empresa operadora registrada no se quita el operador…») el subcontratista presentaba y esperaba 422; esta tarea hace que reciba 403, así que el 422 con `acta_conjunta` se comprueba con el concesionario y el subcontratista ahora espera 403.
- Sin migraciones: los bloqueos son de las consultas. `SPEC.md` del módulo y una línea nueva en `docs/arquitectura.md` (orden de bloqueos y test que fija el orden de llegada).
- Revisión: esta sesión no tiene herramienta para lanzar subagentes; la revisión de `revision/SKILL.md` se hizo en una pasada propia con el rol de `revisor-codigo` y `revisor-seguridad` (sin pantallas, sin `revisor-ui`). Se revisaron los ciclos posibles entre todos los caminos que bloquean suceso, expediente o documentos (editar suceso, cierre del suceso, cierre del cruce, editar y presentar el expediente, cargar, corregir y firmar); el único que faltaba era el cierre del cruce, corregido arriba.
- Rama: `tarea/T1-89` tenía un commit de plan de una corrida vieja (cuando T1-89 era otra tarea, ya integrado en desarrollo como T1-97 a T1-103); se integró desarrollo tomando su contenido, así la PR no lo arrastra.
- Verificación: `pnpm lint`, `pnpm typecheck`, `pnpm limites` y `pnpm trazabilidad` en verde; `pnpm test:cobertura --maxWorkers=2` (el `pnpm verificar` con todos los workers lo mató el OOM de la máquina compartida): 4059 de 4061; los dos rojos son de otros paquetes y de tiempos bajo carga (`apps/worker/src/worker.test.ts` cuenta conexiones abiertas y `plataforma/red/src/ubicacion.test.ts` mide < 300 ms) y pasan solos (33 de 33).

### Revisión de la PR #229 (2026-12-02)

- La firma y la corrección tomaban bloqueos compatibles (FOR KEY SHARE del suceso, FOR SHARE del expediente): al soltar el suceso corrían en paralelo y la firma de una versión reemplazada a veces daba 201 (el test fallaba 2 de 20 corridas). Ahora las dos toman el suceso con FOR NO KEY UPDATE (`BloqueoDelSuceso` `documentos`, `bloquearParaCorregirOFirmar`): se esperan entre sí en el orden en que llegaron, la firma que llega detrás de la corrección lee la versión nueva y responde 409. Siguen sin trabar a quien carga documentos (FOR KEY SHARE). El test pasó 50 de 50 corridas.
- `corregirDocumento` (y, en `sucesoAutorizado`, editar y presentar el expediente, cargar documentos y cerrar el cruce) bloqueaba antes de autorizar: un usuario sin alcance tomaba bloqueos y, por la demora del 404, sabía que el suceso existía y que alguien lo editaba. Ahora se autoriza sin bloquear, después se bloquea y se vuelve a autorizar con las filas bloqueadas (test REQ-SUC-010 con el suceso bloqueado desde otra conexión para corregir, firmar, cargar, editar y presentar).
- `firmarDocumento` respondía 409 ante cualquier cambio de versión del expediente mientras esperaba (por ejemplo, un cambio de `conDanos`). Ahora compara solo lo que decide quién firma (`con_operador` y `empresa_operadora`) antes y después del bloqueo; el resto lo deciden `validarQuienFirma` y la versión vigente (test REQ-SUC-010 con una firma detrás de un cambio de `conDanos`: 201).
