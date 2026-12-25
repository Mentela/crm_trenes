---
id: T1-441
titulo: Datos de prueba: completar las pantallas que quedan vacías
etapa: 1
modulo: apps/datos-de-prueba
estado: hecha
depende: [T1-380]
requisitos: []
requiere_humano: false
---

## Objetivo

Con la carga de [T1-380](T1-380-datos-de-prueba-la-red-y-un-expediente-completo-y-firmado.md) ya se puede probar la etapa 1, pero algunas pantallas siguen vacías. La lista está en las Notas de esa tarea.

## Criterio de aceptación

- Se cargan por las rutas de la aplicación los datos de las pantallas vacías que hoy tienen ruta. Lo que no la tiene se nombra en las Notas, con la tarea que la agrega.
- Todo lo cargado dice que es de prueba. Una progresiva cita una fuente solo si la fuente la da para ese lugar.
- Repetir la carga no duplica nada, y no cambia, cierra ni firma lo de una persona, con test.
- Los tests existentes de la carga no se aflojan. `pnpm verificar` en verde.

## Notas

- Prioridad media. No frena probar la etapa 1.
- Pedida por la sesión de revisión en la PR #457, 2026-12-24.

### Qué se cargó

La lista de T1-380 se revisó contra las rutas de la API y las pantallas de hoy. Se cargan por ruta, en tres módulos nuevos de la carga:

- **Gestión ambiental** (`src/gestionAmbiental.ts`): licencias, inspecciones, desvíos, acciones correctivas, residuos, gestión social (registros y reclamos) y remediaciones.
- **Plan de respuesta** (`src/planDeRespuesta.ts`): versiones, cambios significativos, simulacros, padrón, capacitaciones, contactos de emergencia y recursos de auxilio.
- **Seguimiento de sucesos** (`src/seguimientoDeSucesos.ts`): avisos, pedidos de informe, daños con su planilla, convenios de pasajeros, demandas y partes diarios emitidos.

Las remediaciones y los partes emitidos solo entran si la toma de posesión de la configuración ya pasó, al menos 20 y 2 días antes de la referencia. Si no, el comando dice que faltan.

### Qué no se carga

- **Legajos ambientales de contratistas.** La ruta exige un CUIT que valide, y uno así puede ser de una empresa o una persona real. Ninguna tarea del plan lo resuelve. Propuesta: «Ambiente: admitir en un legajo de prueba un CUIT que no valida, sin aflojar la regla fuera de la base de pruebas».
- **Incidentes ambientales.** No tienen ruta de alta: los abre el worker desde los sucesos (T1-52, hecha), y la carga no lo corre. No se probó correr el worker sobre una base cargada.
- **Registro semestral.** La vista se arma con los semestres desde la toma de posesión, y emitirlo pide un semestre terminado. No hay nada que cargar antes. Las pantallas para emitir y enviar son de T1-451.
- **Zonas y jurisdicciones de la red.** No tienen ruta: T1-447.
- **Clase de vía, velocidades, carga por eje y superestructura.** No estaban entre las pantallas vacías de T1-380, pero la ficha y la tira las muestran «sin dato» y desde T1-444 tienen ruta. No se cargan acá: agregar una capa después de que alguien registró el acta de la red frena la confirmación de esa acta (T1-444), y hace falta su propio control. Propuesta: «Datos de prueba: cargar las capas de vía sin frenar el acta de una persona».

### Lo de una persona

- La carga no agrega nada a un suceso que alguien cambió. No firma la planilla, no cierra una acción, un retiro, una reconstrucción o una remediación, no contesta un reclamo y no comunica un plan si el registro no quedó como ella lo dejó. En cada caso lo dice al final. Si una línea ya tiene un plan de una persona, no le agrega versiones.
- **Cómo sabe que un suceso no cambió:** compara todos los datos del alta que devuelve la API. **Límite:** el conductor y el jefe de tren son reservados y no vienen con el suceso, así que una corrección que toque solo eso no se nota.
- **El parte diario se envía solo en la corrida que lo emite.** `concesionario` es el único usuario del realm que puede emitirlo y es el de la carga, así que uno que ya estaba no se distingue del de una persona. Si la carga se corta entre emitir y enviar, queda sin enviar.
- **Límite:** en lo demás, lo que alguien haga con el usuario `concesionario` y los mismos textos que usa la carga se toma como de la carga, igual que en T1-380.
- **Límite:** si la carga se corta entre validar un aviso y registrarlo, al repetirla queda una validación de más. No hay ruta para leer las validaciones.

### Tests

- **Asserts cambiados:** uno. En `cargar.test.ts`, «toda regla se ejercita» exigía todas las reglas menos las de `/ambiente/pasivos-detectados`. Ahora exceptúa también las de `/ambiente/remediaciones` y `/sucesos/documentos-a-la-cnrt`, que en ese archivo no se cargan porque la toma de posesión no pasó. `cargarConRed.test.ts` sigue exigiendo todas, sin excepción.
- **Un tope cambiado, sin tocar sus asserts:** el test «una carga que se corta cada pocos pedidos» pasó de unos 37 s a unos 51 s con la máquina cargada, y tenía el tope común de 60 s. Ahora tiene 120 s. Sigue cortando cada 23 pedidos y además compara los tres módulos nuevos.
- **Una cuenta cambiada en el resumen:** «Ambiente» deja de contar los pasivos generados por las obras, que se ven en las remediaciones. Los asserts exactos de esa cuenta no cambiaron.
- **Orden:** los tres módulos se escribieron antes que sus tests. Los cinco tests de `cargarConRed.test.ts` se vieron en rojo antes de conectar los módulos a la carga. Los de `loDeUnaPersona.test.ts` pasaron la primera vez, y se comprobó que muerden sacando de a una las condiciones que protegen lo de una persona: dos quedaron sin test y se les agregó uno, y una sobraba y se sacó.

### Verificación y revisión

- En local, en verde: lint, tipos (con `--workspace-concurrency=1`), límites, trazabilidad y `apps/datos-de-prueba` completo. La corrida completa con cobertura queda para el CI. No se tocó ninguna pantalla: no se corrió e2e ni se miraron las pantallas en un navegador con esta base.
- **Revisión:** dos revisores en contexto limpio, de código y de seguridad, sobre 88d64a7. Encontraron un problema de gravedad media, ya corregido: solo se comparaban doce datos del suceso, y si una persona cambiaba otro, como las víctimas o el clima, la carga le seguía agregando avisos. Los trece tests nuevos de esos datos se vieron en rojo antes. La corrección no la miró otro revisor.

## Para la revisión final

- **Tema:** 2. Plazos y comunicaciones a la CNRT, el Concedente y la AC
- **Prioridad:** alta
- **Qué cambió:** la carga de datos de prueba registra comunicaciones inventadas: el plan de respuesta de Belgrano a la CNRT, el parte diario de la víspera, avisos a la CNRT, a la policía, al seguro y a los operadores, y el aviso de una demanda a un operador. También firma, como Jefe de UP, la planilla de costos de un daño inventado.
  En `cargar.test.ts`, «toda regla se ejercita» exceptuaba solo los pasivos detectados y ahora exceptúa también las remediaciones y los documentos a la CNRT, que ahí no se cargan; en `cargarConRed.test.ts` se exigen todas.
- **Por qué es sensible:** son registros con la forma de una comunicación a la autoridad y de una firma. Nada sale del sistema y la carga solo corre en una base local, pero no se tienen que confundir con los de una persona ni completar un trabajo suyo.
- **Qué mirar:** ¿alcanza con que el destinatario o la constancia digan «DATO DE PRUEBA», y con que la carga envíe el parte solo si lo emitió en esa misma corrida?
- **Si está mal:** en una base de pruebas podría verse como enviado a la CNRT un parte que emitió una persona, o como comunicado un plan suyo. El control que le impide correr contra producción no se tocó, y sigue con el límite que ya dice el README.
