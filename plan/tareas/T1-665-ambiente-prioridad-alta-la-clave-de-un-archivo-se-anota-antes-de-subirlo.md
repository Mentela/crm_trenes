---
id: T1-665
titulo: Ambiente: prioridad alta: la clave de un archivo se anota antes de subirlo
etapa: 1
modulo: modulos/ambiente
estado: lista
depende: [T1-640]
requisitos: []
requiere_humano: true
---

## Objetivo

Dieciséis flujos de ambiente suben el archivo al almacén, que no se puede vaciar, y después auditan. Si la auditoría está ocupada, el pedido contesta 503, no se guarda nada y el archivo queda sin ninguna fila, registro ni línea del log que lo nombre. Cada reintento sube otra copia. En los puntos cargados sin conexión, el teléfono reintenta solo: con dos envíos rechazados y uno aceptado, de 2 fotos quedaron 6 archivos, 4 de ellos sin nada que los nombre. Una foto puede mostrar personas.

## Criterio de aceptación

- **La clave se anota y se confirma antes de subir,** como `registrarActa` de la red (`modulos/red-ferroviaria/src/aplicacion/actaDeTdP.ts`) o `cargas_de_evidencia` de sucesos. Con la auditoría ocupada no queda en el almacén ningún archivo que nada nombre (test con la cabeza tomada de verdad por otra conexión, contando los objetos del almacén).
- **Un reintento del teléfono usa lo ya subido y no agrega otra copia:** el mismo envío tres veces, con la auditoría ocupada en las dos primeras, deja un solo punto y un archivo por foto (test). Hoy la cola manda siempre la misma `Idempotency-Key` y ningún código del servidor la lee.
- Vale para todos: puntos, pasivos y su comunicación, remediaciones, inspecciones, acciones correctivas, incidentes (la medida de contención y el aviso de derrame), SGAS y su acuse, acuse de la línea de base, licencias, legajos, gestión social, residuos y pedidos de información. Un test recorre la lista, para que uno nuevo no quede afuera.
- Lo que se anotó y no se llegó a usar se puede encontrar: la nota dice cómo.
- Si hace falta una migración, no borra ni reescribe datos.
- Los asserts existentes no se aflojan. `pnpm verificar` en verde.

## Fuentes

- Ley 25.326, art. 9; REQ-PLA-003
- `modulos/ambiente/src/aplicacion/comun.ts` y `evidencias.ts`: casi todos suben por ahí; la foto del cierre de una remediación, directo en `remediaciones.ts`
- `plataforma/ui/src/sinConexion/cola.ts`: la cola que reintenta. No se toca acá

## Notas

- **Sensible, prioridad alta, antes de cargar datos reales.** Al cerrarla lleva la sección «Para la revisión final»: tema 9 (Evidencias que no se pueden borrar).
- Un 503 en el primer envío directo no se encola: la pantalla avisa y deja los datos. Si la persona vuelve a guardar, hoy también sube otra copia. Si para resolverlo hay que cambiar la cola o la pantalla de otro módulo, se dice en la nota y va aparte.
- Comprobado el 2026-12-31 con la base, el almacén y la auditoría tomada de verdad, sobre la rama de la PR #641.
- Pedida por la sesión de revisión al leer la PR #641, 2026-12-31. No la frena.
