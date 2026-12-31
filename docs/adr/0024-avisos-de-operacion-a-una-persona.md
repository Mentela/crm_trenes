# 0024. Cómo le llega un aviso a quien opera el sistema

Estado: Aceptada: A con enmiendas · Fecha: 2026-12-28 · Decide: Lorenzo, al integrar la PR de T1-577, porque suma un paquete nuevo; la recomendó la sesión de revisión en la PR #580 (`plan/decisiones.md`) · Origen: revisión de la PR #444 (T1-411) · Aplica: [T1-427](../../plan/tareas/T1-427-worker-un-resto-de-exportacion-que-no-se-puede-borrar-le-llega-a-una-persona.md)

## Contexto

Cada worker borra de su disco, al arrancar y cada 30 minutos, los restos en claro de exportaciones cortadas. Pueden tener los datos reservados de toda la concesión (Ley 25.326, art. 9). Si no puede borrar uno, deja una línea en el log y un trabajo `failed` por vuelta en la cola `exportacion.completa.limpiar-restos`. Para verlo hay que ir a buscarlo, y pg-boss borra esos trabajos a los 7 días. T1-427 pide que le llegue a una persona.

**Hoy no hay canal.** Lo que hay y por qué no alcanza:

| Qué hay | Por qué no es un canal |
| --- | --- |
| Log del worker (pino) y colas `failed` de pg-boss | Nadie los mira. Quién junta y quién lee el log está sin definir ([handoff](../../plan/handoff-cierre.md), sección c) |
| OpenTelemetry (`plataforma/observabilidad`) | Manda trazas y métricas a un colector si se lo configura. No hay colector ni alertas en el repo, y una métrica no lleva la ruta |
| Webhooks de `plataforma/eventos` (ADR 0003) | Van a sistemas externos, no a una persona. La ruta de un disco no tiene que salir |
| Avisos de STC y tráfico (T1-387 y T1-388) | Son vencimientos del pliego, por línea y para el concesionario. Su pantalla todavía no está ([T1-390](../../plan/tareas/T1-390-web-prioridad-alta-los-avisos-de-stc-y-trafico-le-llegan-a-una-persona.md), `lista`) |
| `avisar()` de `plataforma/ui` | Es un mensaje en la pantalla de quien está haciendo algo. No se guarda |

**Otros que ya lo necesitan:**

- [T1-290](../../plan/tareas/T1-290-worker-anclar-la-cabeza-con-periodo-fijo-y-publicar-los-anclajes-en-el-almacen-de-anclas.md) alerta «por el canal de avisos que tenga el worker» si no puede publicar un anclaje, y [T1-321](../../plan/tareas/T1-321-worker-verificacion-completa-y-periodica-de-la-cadena-de-auditoria-con-alerta.md) usa «el mismo canal» si la cadena de auditoría no verifica. Las dos están `lista`.
- La conciliación de fotos y la de los PDF del acta fallan cada hora hasta que alguien las mire ([T1-393](../../plan/tareas/T1-393-bienes-prioridad-alta-la-conciliacion-de-fotos-no-marca-nada-si-el-almacen-no-es-el-correcto.md), [T1-534](../../plan/tareas/T1-534-bienes-prioridad-alta-cierre-manual-de-los-pdf-del-acta-perdidos-con-registro.md)). El handoff pide lo mismo para una foto con un error permanente (fila de la PR #402).
- El handoff (sección d) pide una alerta por 5xx sostenido de la verificación para terceros y un monitor del bucket de anclas ([T1-289](../../plan/tareas/T1-289-infra-bucket-de-anclas-con-compliance-y-politica-iam-propia.md)). Los dos tienen que ser independientes de quien opera la base.

**Qué dice el pliego.** No pide este canal ni dice cómo avisar. Para el sistema de tráfico, el técnico 9.2.3 pide «medidas razonables» de ciberseguridad y control de accesos, y el 9.2.2, procedimientos documentados para cuando no esté disponible. El correo del contrato 34.3 es para comunicaciones entre las partes, no para esto.

## Opciones consideradas

| Opción | A favor | En contra |
| --- | --- | --- |
| A. **Avisos guardados en una tabla y mostrados en la aplicación a un rol** | Sin servicios nuevos. Un aviso por resto y su cierre salen de comparar la tabla con el disco: sobrevive a un reinicio. La ruta no sale del sistema y se controla quién la lee | Hay que entrar para verlo. No sirve si la base o el worker están caídos. Lleva un paquete, una ruta y una pantalla |
| B. Correo | Le llega a la persona sin que entre | Falta un proveedor, su credencial y quién lo recibe. Copia la máquina y la ruta fuera del sistema. Igual hace falta la tabla para no repetir y para saber qué se resolvió |
| C. Alertas de la infraestructura sobre el log | Anda con la base caída y puede ser independiente de quien la opera. Casi sin código | Depende de definir antes a dónde va el log, que puede citar datos de personas. Uno por resto, el cierre y no repetir al reiniciar quedan en reglas fuera del repo, sin tests |

## Decisión

**Aceptada A, con las enmiendas de abajo.** Donde difieren, valen las enmiendas. B se puede sumar después, leyendo la misma tabla. C hace falta igual para lo que A no ve; la define el despliegue y no se decide acá.

1. **Dónde vive.** Un paquete nuevo, `plataforma/operacion`, con su esquema `operacion` y una tabla `avisos`. No va en `apps/worker`, porque las migraciones salen solo de `plataforma/` y `modulos/`, ni en `modulos/exportacion`, porque lo usan otros. El paquete da dos funciones: dejar un aviso y dar por resuelto uno.
2. **Qué guarda.** Tipo (lista cerrada en el código), máquina, ruta, código del error, desde cuándo, última revisión, cuándo se resolvió y cómo. Nunca el contenido ni el mensaje del error.
3. **Uno por problema.** Un índice único sobre tipo, máquina y ruta entre los abiertos. Verlo otra vez solo actualiza la última revisión, también después de reiniciar.
4. **Cómo se resuelve.** Lo cierra el worker de la misma máquina en la vuelta en que el resto ya no está, y solo si pudo leer la carpeta que lo contiene. El de la carpeta ilegible se cierra cuando se vuelve a leer. El resuelto se sigue viendo 30 días como tal: es el segundo aviso que pide T1-427.
5. **Qué es «la máquina».** Un nombre estable que da el despliegue, uno por disco; por omisión, el `hostname`. En un contenedor el `hostname` puede cambiar en cada arranque, y entonces el aviso se repetiría y el anterior no se cerraría nunca.
6. **Máquina dada de baja.** Nadie vuelve a mirar ese disco. Una persona cierra el aviso a mano y elige el motivo de una lista (carpeta borrada a mano, volumen destruido), sin texto libre. Queda quién y cuándo.
7. **Quién lo ve.** El rol `administracion` del concesionario, que ya existe, no se combina con subcontratista, operador ni CNRT y audita cada consulta. Lo ve al entrar, en Panorama. Los otros roles no lo ven ni lo piden.
8. **Quién puede leer una ruta de disco.** Ese rol, quien administra la base y sus respaldos, y quien lea el log, donde ya está hoy. La máquina y la ruta quedan afuera de la exportación final (`excluidos.columnas`, como el secreto de los webhooks). La auditoría registra que el aviso se abrió o se cerró, con su tipo y su id, sin la máquina ni la ruta: la cadena no se puede corregir. No se publica un evento, así no puede salir por un webhook.
9. **Permisos de la base** (ADR 0011 y 0018). `crm_worker` abre, actualiza y cierra; `crm_app` lee y solo escribe el cierre a mano. Nadie borra.

### Enmiendas (2026-12-28)

1. **En producción el nombre de la máquina es obligatorio** (cambia el punto 5). Sin él, el worker lo dice al arrancar, como con el resto de su configuración. El `hostname` queda para desarrollo.
2. **Dos discos con el mismo nombre no se cierran los avisos entre sí** (completa el punto 4). Con el nombre repetido por error, un worker no encontraría la ruta del otro y daría por resuelto un resto que sigue ahí, con datos personales. Propuesta: un id al azar en un archivo dentro de la carpeta de restos, guardado también en el aviso, y se cierra solo si coincide. Va algo más simple si lo cubre, con un test de ese caso.
3. **Panorama pide los avisos al entrar y no repite solo cada tanto** (completa el punto 7). Cada consulta de ese rol se audita y toma la cabeza de la cadena.
4. **T1-290 y T1-321 siguen dejando su `error` en el log aunque usen esta tabla,** y no esperan a este paquete. Quien puede alterar la cadena también puede cambiar la tabla.

### Enmiendas (2026-12-31)

Las decide Lorenzo al integrar la PR de T2-113. Las recomienda la sesión de revisión (PR #666 y #678).

5. **Un motivo más para cerrar a mano: se recuperó el acceso** (cambia el punto 6, que tenía dos). Solo para el aviso de la carpeta ilegible, cuando se puede leer de nuevo y adentro no queda ninguna exportación cortada. Con la lista de hoy, la auditoría, que no se corrige, guarda «carpeta borrada a mano» aunque no se haya borrado nada. Sigue sin texto libre. Aplican: [T1-674](../../plan/tareas/T1-674-operacion-motivo-propio-para-la-carpeta-que-se-volvio-a-poder-leer.md), [T1-678](../../plan/tareas/T1-678-api-cerrar-un-aviso-porque-se-recupero-el-acceso.md) y [T1-675](../../plan/tareas/T1-675-web-cerrar-un-aviso-porque-se-recupero-el-acceso.md).
6. **Dos avisos que no son de un disco** (completa los puntos 2, 3, 4, 6 y 8): una entrega de eventos que agotó sus intentos y una tarea de una vez por día que no corrió. Hoy las dos quedan solo en el log o en una tabla que nadie mira. Aplican: [T1-689](../../plan/tareas/T1-689-operacion-avisar-de-una-entrega-agotada-y-de-una-tarea-diaria-que-no-corrio.md), [T1-691](../../plan/tareas/T1-691-api-los-avisos-que-no-son-de-un-disco-se-listan-y-se-cierran.md), [T1-692](../../plan/tareas/T1-692-web-los-avisos-que-no-son-de-un-disco-se-entienden.md), [T1-657](../../plan/tareas/T1-657-worker-avisar-a-quien-opera-que-una-entrega-se-agoto.md) y [T1-690](../../plan/tareas/T1-690-worker-avisar-a-quien-opera-que-una-tarea-diaria-no-corrio.md).
   - **Con qué se identifican.** La entrega, por el suscriptor: el nombre interno (`<módulo>.<propósito>`) o el id de la suscripción externa. La tarea, por su nombre. Hay uno abierto por cada uno, sin importar qué worker lo vio. No llevan máquina, disco ni ruta, y el nombre no se guarda en esas columnas.
   - **Qué guardan.** Ese nombre, el código del error y, en el de la tarea, la fecha que se perdió. Nunca datos del evento, la dirección del suscriptor ni el mensaje del error.
   - **Cómo se cierran.** Solos: cuando la tarea vuelve a terminar bien, o cuando no queda ninguna entrega agotada de ese suscriptor. Los puede cerrar cualquier worker. La regla del punto 4 y la del id del disco (enmienda 2) siguen solo para los avisos de un disco.
   - **A mano, con un motivo propio: ya no existe.** Solo para un suscriptor o una tarea que ya no están, porque si no quedarían abiertos para siempre. Sin texto libre. Los motivos de un disco no valen para estos, ni este para los de un disco.
   - **Qué sale.** El nombre y la fecha salen en la exportación final: no dicen dónde hay datos personales. La auditoría sigue como en el punto 8, con el tipo y el id. No se publica ningún evento.

Se empieza con el rol `administracion`. Quién va a operar, y si puede tenerlo, se confirma antes de producción ([handoff](../../plan/handoff-cierre.md), sección c).

## Consecuencias

- **Quien opera tiene que tener el rol `administracion`, o alguien que lo tenga se lo pasa.** Ese rol también pide y aprueba exportaciones completas (con dos personas), así que es más de lo que hace falta para leer un aviso. Si en la organización real quien opera no debe tenerlo, se suma un rol propio en `plataforma/identidad` y en Keycloak; la tabla no cambia. Es lo principal para confirmar.
- La pantalla dice cuándo se revisó por última vez cada aviso abierto. Si pasó más de una hora, avisa que ese worker puede estar apagado.
- No sirve para lo que tiene que ser independiente de quien opera la base (ADR 0021): esa persona puede cambiar la tabla. T1-290 y T1-321 pueden usarla además del log, pero el monitor del bucket y la alerta por 5xx siguen aparte.
- Si se acepta, una PR de plan abre tres tareas: el paquete `plataforma/operacion`; la ruta en `apps/api`, y Panorama en `apps/web`. T1-427 pasa a `lista` y depende de la primera.
- La revisión diaria de la cola (handoff, sección c) sigue hasta que esté la pantalla, no solo T1-427.
- Volver atrás es barato: se deja de escribir y se saca la pantalla. No toca datos del negocio, y el log y la cola siguen como están.
- Cuándo revisar: cuando se defina el despliegue, o si un aviso queda abierto más de un día sin que nadie lo haya mirado. En ese caso se suma el correo.
