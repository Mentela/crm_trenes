---
id: T1-632
titulo: Eventos: la consola del despachador no escribe el error entero
etapa: 1
modulo: plataforma/eventos
estado: hecha
depende: [T1-582]
requisitos: [REQ-PLA-003]
requiere_humano: true
---

## Objetivo

Desde [T1-582](T1-582-worker-prioridad-alta-una-tarea-que-falla-no-deja-datos-de-personas-en-el-log.md) el log del worker lleva solo un resumen de cada error. En `plataforma/eventos` quedan tres restos.

## Criterio de aceptación

- La consola de respaldo del despachador, cuando falla `alFallar`, escribe el resumen y no el error entero (test con un error que cita un nombre).
- `IntentoFallido` deja de decir que el mensaje del error quedó en el log del worker.
- Los dos avisos que el despachador manda como `Error` tienen clase propia. El worker los sigue mostrando enteros mientras los reconozca por su texto (test).
- Los asserts existentes no se aflojan. `pnpm verificar` en verde.

## Fuentes

- REQ-PLA-003; Ley 25.326, arts. 4 y 9

## Notas

- **Sensible, prioridad media.** Lleva la sección «Para la revisión final»: tema 3 (Datos personales y reservados).
- Pedida por la sesión de revisión en la PR #621, 2026-12-30.

### Qué se hizo (2026-12-30)

- **La consola de respaldo** (`src/fallas.ts`, `porLaConsola`) escribe un texto fijo y una línea con la cola, el id del trabajo y el resumen del núcleo (`resumenDelError`): clase, código, tabla, restricción y dónde falló. No van los datos del trabajo. El error del log va resumido igual, en `falloDelLog`: puede repetir lo que no pudo escribir.
- **Son tres lugares, no dos.** Además de `registrarFalla` y del aviso de un tipo no externo, el `alFallar` por omisión de `crearDespachador` también escribía el error entero en la consola. El worker siempre pasa el suyo.
- **Un `alFallar` que falla ya no se escapa.** Si pasaba en el barrido, el error del log quedaba sin atender: Node lo escribía entero y el proceso terminaba. Si pasaba al avisar de la marca de la base, la entrega contaba un intento en lugar de quedar retenida. Ahora los dos salen por la consola, resumidos. Con el worker no pasaba, porque su `alFallar` no lanza.
- **`IntentoFallido`** dice «En el log del worker quedó dónde falló, sin el mensaje del error», el mismo texto que usa el worker. Los trabajos ya guardados no cambian.
- **`AvisoDelDespachador`** es la clase de los dos avisos, y la exporta el índice de `@crm/eventos`. Los textos no cambiaron: el worker los sigue reconociendo.
- **El nombre de un suscriptor** (pedido de la sesión de revisión en la PR #621): el índice exporta `NOMBRE_DE_SUSCRIPTOR` y `suscriptorInvalido(suscriptor)`, que devuelve qué está mal en el nombre o en los filtros, o `undefined`. El despachador usa la misma función.

### Lo que queda para `apps/worker`

No se tocó. La próxima vez que se toque cada archivo:

- `src/composicion.ts`: borrar su copia de `NOMBRE_DE_SUSCRIPTOR` y su `validarSuscriptor`, y lanzar `RegistroInvalido` con lo que devuelva `suscriptorInvalido`. Los textos son los mismos.
- `src/fallas.ts`: `avisoDelDespachador` puede ser `error instanceof AvisoDelDespachador`, y sobran las dos expresiones regulares.

### Qué se pierde

- Con el log caído, el mensaje del error ya no se ve en ningún lado, igual que en el log. De un receptor que no contesta HTTP queda la clase; el código `HPE_*` no está en el vocabulario del núcleo.

### Asserts existentes que cambiaron

Todos porque la tarea lo pide.

| Test | Exigía | Exige |
| --- | --- | --- |
| `fallasSinMensaje.test.ts` (`salida`, la usan casi todos) y `fallas.test.ts`, `IntentoFallido` | «El mensaje del error quedó en el log del worker» | El texto nuevo, completo |
| `fallasSinMensaje.test.ts`, «si el log falla…» (cambió también el título) | El mensaje de la base, con el nombre, en la consola | La clase y el código, y que el nombre y el mensaje no estén |
| `entradaDeFallas.test.ts`, los bytes de una respuesta | El mensaje del error en la consola | La clase, y que el mensaje no esté |
| `entradaDeFallas.test.ts`, de quién es la falla | El prefijo, el error entero y el error del log | El prefijo con el trabajo y la cola, y el contenido exacto de la línea. El error de prueba pasó de `Error` a `RangeError`, para distinguirlo del error del log |
| `marca.test.ts`, la marca dudosa se avisa una vez | `Error: Los webhooks…` | `AvisoDelDespachador: Los webhooks…`, con el mismo texto |

### Verificación

- **En rojo antes del cambio:** 31 tests de los seis archivos tocados.
- Con PostgreSQL y pg-boss reales, publicando como `crm_app` y despachando como `crm_worker`: un error de la base que cita un nombre, en un suscriptor y en el barrido, con el log caído y sin `alFallar`, no lo deja en la consola.
- **El worker sigue mostrando los avisos enteros:** lo prueba su test que ya estaba, con el despachador real («los dos avisos que arma el despachador…», `apps/worker/src/fallasSinMensaje.test.ts`), sin cambios. El texto exacto está fijado también en `externos.test.ts` y `marca.test.ts`.
- En verde, con Node 24: lint, límites, trazabilidad, los tipos de `plataforma/eventos`, `apps/worker`, `apps/api` y `modulos/sucesos`, y Vitest sobre `plataforma/eventos`, `apps/worker`, `apps/api` y `eventosExternos.test.ts` de sucesos. En la primera corrida del worker, dos tests (`composicion.test.ts` y `principal.test.ts`) pasaron el tiempo cuando la máquina se quedó sin memoria; repetidos solos, pasan. `pnpm verificar` entero queda para el CI.

## Para la revisión final

- **Tema:** 3. Datos personales y reservados
- **Prioridad:** media
- **Qué cambió:** cuando falla el envío de un evento y además no se puede escribir en el log, el sistema deja constancia en la consola. Antes escribía el error completo; ahora escribe qué trabajo falló, qué clase de error fue, su código y en qué archivo y línea pasó. Además, lo que queda guardado en la cola ya no dice que el mensaje está en el log, porque no está.
- **Por qué es sensible:** el mensaje de un error de la base puede citar el nombre o el documento de una persona, y la consola la lee gente que no tiene por qué verlo (Ley 25.326, arts. 4 y 9). También quita información a quien investiga una falla.
- **Qué mirar:** los dos avisos que siguen enteros (los webhooks frenados por la marca de la base, y una suscripción que pide un evento que no sale), ¿tienen solo textos del sistema?
- **Si está mal:** se corrige en `plataforma/eventos/src/fallas.ts`, sin tocar la base. Lo que ya se haya escrito en una consola con datos de una persona hay que borrarlo aparte.
