---
id: T1-32
titulo: Sucesos: convenios de pasajeros con su vínculo, estadística y reloj de demandas
etapa: 1
modulo: modulos/sucesos
estado: hecha
depende: [T1-22]
requisitos: [REQ-SUC-028, REQ-SUC-029]
requiere_humano: false
---

## Objetivo

Vincular cada suceso con un tren de pasajeros al convenio que corresponde, emitir la estadística por convenio y período y controlar el aviso de demandas y reclamos al operador. El informe a la CNRT con copia al operador es T1-73.

## Criterio de aceptación

- Un suceso con un tren de pasajeros queda vinculado a su convenio (catálogo con plazo y calendario de cada uno).
- Una demanda vinculada abre un reloj con el plazo y el calendario del convenio (48 h corridas o 2 días hábiles) que se cumple con el aviso enviado con copia adjunta y constancia.
- La estadística de accidentes por convenio y período sale reproducible.
- Toda ruta que cuelga de un suceso (por su id o por el id de una demanda vinculada) carga el suceso en el caso de uso y llama `exigir(usuario, accion, { tipo: "suceso", id, empresa, linea, ramal })` antes de leer o escribir; los listados filtran en SQL con `filtroDeAlcance`. Test de integración: un usuario de otra empresa y uno de otro ramal reciben 404 al vincular ese suceso a un convenio o registrar una demanda, y no ven nada de ese suceso en los listados.
- Deja REQ-SUC-028 en `Estado: en-curso`, con sus tests nombrándolo: lo pasa a `hecho` T1-73.
- Pasa REQ-SUC-029 a `Estado: hecho` (es la última tarea del grafo que lo cubre; antes: T1-19), con al menos un test que lo nombra en el título.

## Fuentes

- [plan/requisitos/SUC.md](../requisitos/SUC.md)
- Convenios con SOFSE del anexo 4 de los PBCP; circular 5, consulta 98

## Notas

- Creada por T0-30 (planificación de la etapa 1).
- Ajustada por la revisión de la PR #40: autorización por recurso (`config.permiso` solo mira el rol; el alcance sobre el recurso lo aplica el caso de uso, `plataforma/identidad/src/plugin.ts`).
- Plan y ejecución (T1-32, agente autónomo):
  1. Dominio puro `modulos/sucesos/src/dominio/convenios.ts`: catálogo de los convenios del anexo 4 (Acuerdo Marco SOFSE–BCyL 2014, Retiro–Rufino, Cabred–Rufino, Córdoba 2014, Salta 2025, Chaco 2025, Garupá–Encarnación) con operador, líneas, norma, plazo y calendario del aviso; validación del vínculo (el convenio rige en la línea del suceso, tren obligatorio), de la demanda y del aviso (medio fehaciente, copia adjunta y constancia con SHA-256); `estadisticaPorConvenio` pura. `relojDeDemanda` sale de `relojesDelSuceso` para usarlo suelto.
  2. Migración `0014-convenios-de-pasajeros.sql`: `vinculos_con_convenio` (uno por suceso, inalterable) y `demandas_del_suceso` (plazo copiado del convenio; aviso entero y una sola vez; después nada cambia). Sin DELETE/TRUNCATE y con conservación que no se acorta. Test de la base como crm_app en `src/db/convenios.test.ts`.
  3. Casos de uso `aplicacion/convenios.ts`: vincular, registrar demanda (abre el reloj `demanda:<id>`), registrar aviso (lo cumple), lecturas, listados filtrados en SQL con `condicionDe` y estadística por convenio y período con corte y huella. La edición del suceso (`sincronizarRelojes`) ahora incluye las demandas, para no descartar su reloj.
  4. Rutas `http/convenios.ts` con `config.permiso` (`sucesos.convenio-de-pasajeros`, `sucesos.demanda`), esquemas y OpenAPI; eventos `sucesos.convenio-de-pasajeros-vinculado`, `sucesos.demanda-registrada` y `sucesos.demanda-avisada`. SPEC.md y una línea de ejemplo en docs/arquitectura.md.
  5. Tests de integración `http/convenios.test.ts` contra PostgreSQL real, con el 404 a otra empresa y otro ramal en cada ruta que cuelga del suceso o de la demanda y los listados y la estadística vacíos.
- Decisiones (dentro de lo que ya fija el módulo, sin ADR nuevo): el catálogo de convenios es código del dominio (como las tipologías), con la lista repetida en un check de la base y un test que las compara. «Interpretación: validar con el asesor»: los «dos (2) días» sin calificar del Acuerdo Marco art. 7 y del contrato de Córdoba art. 17 se cuentan como 48 h corridas; Cabred–Rufino no tiene texto legible y se rige por el Acuerdo Marco. Los días hábiles del convenio son los administrativos del calendario del módulo. La copia adjunta y la constancia se registran por nombre o referencia y su SHA-256 (el archivo va al expediente o a las evidencias). La estadística cuenta por la fecha del suceso en Argentina y solo lo registrado hasta el corte, con el reloj de la aplicación; la huella es el SHA-256 de período, corte, filtro y números.
- REQ-SUC-028 queda `en-curso` (el informe a la CNRT con copia al operador y constancia de ambos envíos es T1-73); REQ-SUC-029 pasa a `hecho`.
- Pendiente fuera de alcance: la derivación de avisos (`aplicacion/avisos.ts`) todavía pasa `trenDePasajeros: null`; conectarla con el vínculo es parte del informe con copia al operador (T1-73). El vínculo no se corrige una vez registrado (habría que sumar una corrección auditada si hace falta). La citación del operador como tercero en el juicio no se registra.
- Contenido de las fuentes: no se encontraron instrucciones dirigidas al agente en la tarea, los requisitos ni docs/fuentes.
- Revisión: la sesión no tenía herramienta para lanzar subagentes, así que la revisión de código y seguridad la hizo la misma sesión siguiendo los roles de `revisor-codigo` y `revisor-seguridad` (autorización por recurso en cada ruta, filtros de alcance en SQL de listados y estadística, concurrencia del aviso con `for update`, datos personales en eventos). Sin hallazgos críticos ni altos. A considerar: la `referencia` de la demanda podría traer un nombre (carátula); la ruta y el SPEC piden número de expediente sin datos personales y el evento no la lleva. Si la edición del suceso lo mueve a una línea donde el convenio no rige, el vínculo no se revisa (otra tarea).
- Verificación: `pnpm verificar` en verde (336 archivos, 3173 tests). Sin pantallas: no aplica e2e.
