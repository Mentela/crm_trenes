---
id: T1-411
titulo: Worker: prioridad alta: los restos de la exportación se borran también sin reiniciar
etapa: 1
modulo: apps/worker
estado: hecha
depende: [T1-221]
requisitos: [REQ-PLA-011]
requiere_humano: true
---

## Objetivo

Desde [T1-221](T1-221-worker-prioridad-alta-la-exportacion-completa-no-deja-pedidos-colgados-ni-restos-en-claro.md) el worker borra al arrancar las carpetas de exportaciones cortadas con más de 6 h. Si muere y vuelve antes de ese plazo, la carpeta queda hasta otro arranque, que puede tardar días. Puede tener en claro los datos reservados de toda la concesión. **Tiene que estar antes del primer despliegue a producción** (condición de la sesión de revisión para la PR #438).

## Criterio de aceptación

- La limpieza corre al arrancar y después cada hora como mucho, con las mismas condiciones de borrado de T1-221: hija directa, con el prefijo, carpeta por `lstat`, del usuario del proceso y con más de 6 h.
- Mientras haya un worker vivo, un resto no queda en su disco más de 7 h desde su última modificación.
- Cada worker limpia su propio disco. Un cron de pg-boss lo toma un solo proceso, así que no alcanza: va con un reloj del proceso o equivalente. Un test lo comprueba con dos workers y dos carpetas temporales.
- Si un resto no se puede borrar, además del log queda un trabajo `failed`, para que se vea.
- El apagado detiene el reloj y no espera la próxima vuelta.
- Los tests nombran REQ-PLA-011 y no dependen de la hora real. `pnpm verificar` en verde.

## Fuentes

- Ley 25.326, art. 9; técnico 9.2.6; REQ-PLA-011; ADR 0015.

## Notas

- **Sensible, prioridad alta:** datos personales en claro en el disco, y un borrado recursivo.
- Pedida por la sesión de revisión en la PR #438, 2026-12-24. Dónde mirar: `src/exportacion/restos.ts` y `alArrancar` en `src/trabajos.ts`.
- Plan y hecho (2026-12-24, agente autónomo):
  1. `src/mantenimiento.ts` (nuevo) y `enCadaProceso` en `src/trabajos.ts`, que reemplaza al `alArrancar` de T1-221 (solo lo usaba esta limpieza). Cada worker corre la vuelta al arrancar, antes de atender las colas, y programa la siguiente al terminar: nunca hay dos a la vez en un proceso.
  2. `src/exportacion/restos.ts`: las condiciones de borrado no cambian. La espera entre vueltas es de 30 minutos y no de una hora, porque con una hora justa lo que tarda cada vuelta ya pasaría de las 7 h.
  3. Si un borrado queda a medias, la fecha de la carpeta cambia y lo que queda esperaría otras 6 h: la limpieza repone la fecha anterior y la vuelta siguiente lo reintenta.
  4. El apagado (`src/worker.ts`) cancela la próxima vuelta. Si hay una corriendo, la espera hasta 5 s antes de cerrar pg-boss, para que pueda dejar su falla.
- Cómo queda el `failed` sin que otro worker tome la limpieza de este disco: el trabajo no es un encargo, es el rastro de algo que ya pasó. Se crea y se falla en una misma transacción, así que nunca se ve en espera. Va a la cola `exportacion.completa.limpiar-restos`, sin reintentos y que ningún worker atiende. Dice la máquina, el proceso, la ruta de cada resto y el código del error del sistema, sin contenido. Quien reintenta es el mismo proceso, en su vuelta siguiente. Es una cola más con las reglas del ADR 0003, sin permisos ni tablas nuevas: no hizo falta un ADR.
- También queda `failed` si no se puede leer la carpeta temporal, porque entonces no se sabe si hay restos.
- Límites conocidos:
  - Mientras un resto no se pueda borrar, queda un trabajo `failed` por vuelta (hasta 48 por día y por worker). pg-boss los borra a los 7 días, su valor por omisión.
  - Nadie recibe un aviso: hay que mirar la cola o el log.
  - Si la base no responde cuando falla el borrado, queda solo el log; la vuelta siguiente lo intenta de nuevo.
  - Si alguien reintenta a mano ese trabajo en pg-boss, queda en espera sin efecto: la cola no tiene quien la atienda.
  - Si el proceso muere en medio de un borrado, la fecha de la carpeta ya cambió y lo que queda espera otras 6 h desde ahí.
  - Con el worker apagado nadie limpia ese disco: lo hace al volver a arrancar en la misma máquina con el mismo disco.
  - Sin la configuración de la exportación (solo fuera de producción) el trabajo no se registra y no hay limpieza.
- Tests nuevos en `src/exportacion/limpiezaPeriodica.test.ts`, con el worker real en modo producción, `crm_worker` y PostgreSQL. La hora y el reloj de las vueltas los avanza el test. El borrado que falla se simula con una función inyectada: los permisos del disco no frenan a un proceso que corre como root. Ningún test existente cambió.
- Verificación: lint, tipos, límites y trazabilidad en verde. La corrida completa de tests con cobertura no salió en verde: 6489 de 6493, con 4 rojos fuera de `apps/worker` y la máquina compartida cargada. Tres son de `apps/datos-de-prueba/src/cargarConRed.test.ts`, por el tope de 60 s; el otro es de `modulos/sucesos/src/web/TableroDeSucesos.test.tsx` («vuelve a leer el tablero solo cada tanto»), que relee cada 30 ms y espera ver la primera lectura antes de la segunda. Los dos archivos, corridos solos, pasaron enteros (130 de 130 y 51 de 51). Se corrió con Node 22; el repo pide 24.
- El test de `TableroDeSucesos.test.tsx` depende de la velocidad de la máquina. No se tocó: es de otro módulo y tiene su tarea, T1-415.
- La revisión de `delta4c-dev:revision` (código y seguridad) se hizo en esta misma sesión, no en contexto limpio: no había herramienta para lanzar subagentes. **La revisión en contexto limpio se hizo después, sobre `c1d371d`** (código, seguridad y UI): un solo hallazgo, bajo. La línea de T1-221 en `docs/arquitectura.md` sigue nombrando `alArrancar`; queda así, porque en ese archivo una PR común solo agrega líneas, y la línea nueva, justo debajo, dice que `enCadaProceso` lo reemplaza.

## Para la revisión final

- **Tema:** 7. Exportación completa
- **Prioridad:** alta
- **Qué cambió:** cada worker borra las carpetas de exportaciones cortadas con más de 6 horas al arrancar y después cada 30 minutos, solo en su propio disco. Si no puede borrar una, queda un trabajo `failed` con la máquina y la ruta.
- **Por qué es sensible:** esas carpetas pueden tener en claro los datos reservados de toda la concesión (Ley 25.326, art. 9), y el borrado es recursivo y no se deshace.
- **Qué mirar:** ¿alcanza con que un resto que no se puede borrar quede como trabajo `failed` en la cola `exportacion.completa.limpiar-restos` y en el log, o tiene que avisarle a una persona?
- **Si está mal:** se pide una tarea que mande el aviso; mientras tanto, quien opera el sistema mira esa cola y borra a mano la carpeta que nombra cada trabajo.
