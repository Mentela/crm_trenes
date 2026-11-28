# 0012. Contrato de eventos fijado por el consumidor y designaciones por módulo

Estado: Aceptada · Fecha: 2026-11-27 · Aceptada: 2026-11-28 por Lorenzo (registrado en T1-97) · Decide: Lorenzo (se acepta o se rechaza al aprobar la PR #53, plan de la etapa 2) · Origen: T0-31

## Contexto

Al planificar la etapa 2 (T0-31), el plan tomó dos decisiones que ningún ADR cubre. La revisión independiente de la PR #53 las marcó como decisiones de arquitectura: según CLAUDE.md, ninguna se toma sola.

1. **Quién fija el contrato de un evento cuando el productor requiere a una persona.** Ninguna tarea automática puede depender de una con `requiere_humano: true` (STC y boletines son todas humanas). Sin embargo, tráfico, acceso y peaje consumen eventos de STC y boletines. El [ADR 0009](0009-modulo-red-y-consultas-entre-modulos.md) §3 dice que «el nombre y la forma del evento quedan documentados en el `SPEC.md` del que publica». Si se aplica al pie de la letra, el consumidor automático tiene que esperar a la tarea humana que publica.
2. **Funciones reservadas a personas.** Por ejemplo: Operador de Control, controlador de tráfico, agente de Vía y Obras, quien escucha grabaciones y personas del centro de control del STC. Los roles de `plataforma/identidad` (`concesionario`, `subcontratista`, `operador`) no alcanzan para expresarlas, y las tareas de identidad requieren a una persona.

## Decisión (propuesta)

1. **Contrato fijado por el consumidor.** Este punto es una excepción acotada al ADR 0009 §3. Cuando el productor de un evento es una tarea con `requiere_humano: true` y el primer consumidor es automático:
   - el consumidor documenta en su `SPEC.md` el nombre del evento y los campos mínimos que lee, con el lector tolerante del ADR 0009 §3;
   - la tarea humana que publica depende del consumidor, cumple ese contrato y lo copia a su propio `SPEC.md`;
   - de ahí en adelante, el dueño del contrato es el productor, como dice el ADR 0009.

   Los eventos alcanzados son los que enumera la decisión 3 de [T0-31](../../plan/tareas/T0-31-planificar-etapa-2.md).
2. **Designaciones por módulo.** Cada módulo guarda sus designaciones, con usuario, función, línea y vigencia, auditadas. El caso de uso las exige además de `exigir`. Reglas comunes:
   - crear, revocar o cambiar la vigencia de una designación exige el rol `concesionario`;
   - nadie crea, revoca ni cambia la vigencia de una designación propia;
   - un operador, un subcontratista, la autodesignación, la autorrevocación y el cambio de vigencia propio reciben 403 (con tests);
   - un módulo no lee las designaciones de otro: si las necesita, las proyecta desde un evento.

   En tráfico, el registro es de T2-13. STC (T2-69) y boletines (T2-70) tienen el suyo.

## Consecuencias

- El plan de la etapa 2 puede avanzar en paralelo: las tareas automáticas no esperan a las de STC ni a las de boletines.
- Hay un riesgo: que el productor humano publique una forma distinta de la que el consumidor espera. Lo frena que la tarea humana depende del consumidor y tiene que cumplir su `SPEC.md`, y que toda PR humana la revisa una persona.
- Las designaciones quedan repartidas entre módulos. Si más adelante hace falta un registro único, por ejemplo para un tablero de funciones vigentes, hará falta un ADR nuevo y una tarea de `plataforma/identidad` con aprobación humana.
- Si este ADR se rechaza, hay que reordenar el plan: las automáticas que consumen eventos de STC o de boletines pasarían a depender de las humanas que los publican, y por la regla de T0-30 pasarían a `requiere_humano: true`.
