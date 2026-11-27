---
id: T1-19
titulo: Sucesos: dominio de los relojes del suceso y exposición de referencia en UP
etapa: 1
modulo: modulos/sucesos
estado: hecha
depende: [T1-18]
requisitos: [REQ-SUC-004, REQ-SUC-005, REQ-SUC-006, REQ-SUC-007, REQ-SUC-008, REQ-SUC-029, REQ-SUC-030, REQ-SUC-031, REQ-SUC-036]
requiere_humano: false
---

## Objetivo

Migrar los relojes de la demo como dominio puro sobre `@crm/plazos` (feriados nacionales, días hábiles, reloj con aviso y estados), en lugar del reloj propio de la demo, y la exposición de referencia a multas del anexo IV.

## Criterio de aceptación

- Relojes con su base, vencimiento y aviso: restitución (24 h desde el conocimiento, aviso a las 18 h), restablecimiento («objetivo», separado), hecho relevante (24 h, solo con motivo), expediente (fin del 5.º día hábil), pedido de informe (48 h por agente), demandas (48 h corridas o 2 días hábiles según el convenio), aseguradora (24 h desde el primer parte que incluye el suceso) y fuerza mayor (10 DH y 10 DH desde la notificación).
- La hora de conocimiento nunca es anterior a la del suceso; un cumplimiento después del vencimiento queda «cumplido tarde».
- Cada reloj vencido da su multa de referencia en UP y su valor en US$ con el peaje máximo del escenario elegido (escenarios propios del módulo); cambiar el peaje recalcula los US$ y no las UP, y la UI lo rotula «exposición de referencia», nunca monto exigible.
- Cada regla cita su artículo en un comentario.
- Deja REQ-SUC-004 en `Estado: en-curso`, con sus tests nombrándolo: lo pasa a `hecho` T1-28.
- Deja REQ-SUC-005 en `Estado: en-curso`, con sus tests nombrándolo: lo pasa a `hecho` T1-28.
- Deja REQ-SUC-006 en `Estado: en-curso`, con sus tests nombrándolo: lo pasa a `hecho` T1-73.
- Deja REQ-SUC-007 en `Estado: en-curso`, con sus tests nombrándolo: lo pasa a `hecho` T1-87.
- Deja REQ-SUC-008 en `Estado: en-curso`, con sus tests nombrándolo: lo pasa a `hecho` T1-24.
- Deja REQ-SUC-029 en `Estado: en-curso`, con sus tests nombrándolo: lo pasa a `hecho` T1-32.
- Deja REQ-SUC-030 en `Estado: en-curso`, con sus tests nombrándolo: lo pasa a `hecho` T1-74.
- Deja REQ-SUC-031 en `Estado: en-curso`, con sus tests nombrándolo: lo pasa a `hecho` T1-74.
- Deja REQ-SUC-036 en `Estado: en-curso`, con sus tests nombrándolo: lo pasa a `hecho` T1-35.

## Fuentes

- [plan/requisitos/SUC.md](../requisitos/SUC.md)
- C:/Users/loren/Proyectos/demo_trenes/domain/plazos.ts
- C:/Users/loren/Proyectos/demo_trenes/domain/penalidades.ts
- C:/Users/loren/Proyectos/demo_trenes/domain/feriados.ts
- `plataforma/plazos`
- Anexo IV 3, 5.2 y 5.5

## Notas

- Creada por T0-30 (planificación de la etapa 1).
- Ajustada por la tercera revisión de la PR #40 (sesión principal): REQ-SUC-007 lo cierra T1-87.

### Plan (T1-19, agente autónomo)

1. `modulos/sucesos/package.json`: dependencia `@crm/plazos` (workspace) para contar con su reloj, sus calendarios y sus feriados, sin reloj propio.
2. `src/dominio/penalidades.ts`: UP = 100 × peaje máximo (anexo IV 3), multas de referencia (anexo IV 5.2 y 5.5) y escenarios de peaje máximo propios del módulo (piso y tope de cada línea, PBCP art. 7.1 y 7.2).
3. `src/dominio/relojes.ts`: `relojesDelSuceso(entrada, calendario)` arma los relojes con base, vencimiento, aviso, carácter, hito y multa sobre `crearReloj` de `@crm/plazos`; valida que el conocimiento no sea anterior al suceso y que ningún cumplimiento sea anterior a su base (422 con todos los campos juntos). `evaluarRelojDelSuceso` suma el estado «cumplido tarde».
4. `src/dominio/exposicion.ts`: `exposicionDeReferencia(reloj, ahora, escenario)` da UP y US$ para un reloj vencido o cumplido tarde, rotulada «Exposición de referencia» y `exigible: false`.
5. TDD: `relojes.test.ts` y `exposicion.test.ts`, con el requisito en cada título.
6. `validarAltaDelAviso` rechaza también una hora de conocimiento anterior a la del suceso.

### Hecho (T1-19)

- Dominio puro en `modulos/sucesos/src/dominio/`: `relojes.ts` (nueve relojes: restitución, restablecimiento, hecho relevante, expediente, pedido de informe por agente, demandas, aseguradora y los dos de fuerza mayor), `penalidades.ts` y `exposicion.ts`, con sus tests (`relojes.test.ts`, `exposicion.test.ts`) nombrando REQ-SUC-004 a 008, 029 a 031 y 036. Los nueve requisitos quedan `en-curso`; los cierran T1-24, T1-28, T1-32, T1-35, T1-73, T1-74 y T1-87.
- `@crm/plazos` pasa a ser dependencia del módulo (workspace); el lockfile solo cambia el importer de `modulos/sucesos`.
- Decisiones de lectura, para validar con el asesor junto con las ya marcadas en los requisitos:
  - El reloj del expediente corre también para el incidente (el requisito pide el informe /05 en su expediente); la demo lo abría solo para accidentes.
  - Restitución, expediente y descargo se asocian a 10.000 UP (anexo IV 5.2) y el hecho relevante a 100 UP por día empezado de demora (anexo IV 5.5); el 1.000 UP por día de información no presentada queda en la descripción, porque decidir que «no se presentó» no es del reloj.
  - Un reloj cumplido tarde también muestra exposición (la infracción ya ocurrió).
  - La denuncia a la aseguradora no corre hasta que sale el primer parte diario; si se hizo antes, cuenta como cumplida al salir el parte.
  - Los relojes del pedido de informe guardan solo el id del pedido, nunca el nombre del agente (dato reservado, T1-87).
  - El aviso de la restitución es a las 18 h (6 h antes); los demás usan el umbral por defecto de `@crm/plazos` (tres cuartos del plazo).
- La pantalla que rotula la exposición es de T1-35: acá queda el rótulo (`ROTULO_DE_EXPOSICION`) y `exigible: false` en el dominio. No hubo pantallas ni e2e.
- Verificación: `pnpm verificar` en verde con `origin/desarrollo` integrado (110 archivos, 989 tests; el módulo, 91). Corridas anteriores fallaron en tests ajenos al módulo (`apps/worker` por conteo de conexiones, tiempos de `plataforma/db`) por carga del PostgreSQL compartido, que llegó a reiniciarse en modo recuperación; pasaron solos y en la corrida final.
- Revisión: hecha en la misma sesión sobre el diff (no había subagentes revisores disponibles); el único hallazgo, ids repetidos de pedidos o demandas que daban relojes con el mismo id, se corrigió con test.
