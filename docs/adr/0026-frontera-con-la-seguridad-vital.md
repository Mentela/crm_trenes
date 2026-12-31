# 0026. Frontera con la seguridad vital: qué puede mandar el sistema al STC y quién levanta una restricción

Estado: Aceptada por delegación, revisar al cierre · Aceptada: 2026-12-31, por la sesión de revisión · Fecha: 2026-12-31 · Decide: la sesión de revisión, por delegación (ADR 0022): deja vigentes todos los ADR anteriores y no cambia los controles · Origen: T2-60 · Aplica: T2-13, T2-60, T2-61, T2-64, T2-67, T2-68, T2-73, T2-74 y T2-78

## Contexto

El técnico 9.3.1 inc. 3 pide integrarse con el sistema de control de tráfico (STC), no construirlo. REQ-STC-004 deja en el STC emitir, alterar o cancelar una autorización de uso de vía (AUV), bloquear secciones y frenar trenes.

Eso no alcanza para que la integración sea segura. **Lo que el sistema manda también puede causar un accidente:** una restricción levantada antes de tiempo o una sección mal cargada llegan al tren (hallazgos 16 §4, «Datos maestros»). Y obliga a tres módulos, `stc`, `trafico` y `boletines`, y a todo adaptador futuro.

El manual de operación del STC no está en el pliego. Donde no se cita un artículo, es criterio propio.

## Opciones consideradas

| Opción | A favor | En contra |
| --- | --- | --- |
| A. Prohibir una lista de operaciones por su nombre | Simple | Una operación nueva con otro nombre pasa |
| B. **Permitir una lista exacta y pedir dos personas para aflojar** | Lo que no está en la lista falla. Un error de una sola persona no levanta una protección | Levantar una restricción tarda más. Pide designaciones en dos módulos |
| C. No mandar nada al STC, solo registrar | No hay riesgo por lo que se manda | No cumple REQ-STC-013, 015 y 016: habría que cargar todo dos veces |

## Decisión propuesta

**La B.** La sesión de revisión la acordó el 2026-12-31, con los puntos que siguen.

### 1. Lo que nunca puede hacer

- Emitir, confirmar, alterar o cancelar una AUV, tampoco una permisiva, de socorro o de auxilio por cola. Aceptar una permisiva.
- Bloquear o liberar una sección. Pedir, confirmar o liberar una interrupción de vía. Dar un permiso de ocupación.
- Frenar un tren, liberar el freno, o anular o reponer el frenado automático (FAT).
- Mandar un mensaje a un tren o contestar una macro.

### 2. Lo que manda

Restricciones de velocidad, programación de trenes y catálogo de secciones. **Nada más.**

- La lista exacta se controla al compilar y al ejecutar: una operación que no está en ella falla, se llame como se llame. No hay una operación genérica para mandar un mensaje.
- Los tipos son cerrados. Ningún texto libre viaja al tren, salvo «Contacto», con formato y largo limitados.
- La programación no pide ni cancela una AUV.
- El catálogo de secciones lo aprueba una persona distinta de quien lo cargó, con la diferencia completa a la vista y la fecha desde la que rige.
- Todo envío sale de un registro aprobado, con usuario, hora y número de origen. El adaptador lo lee de la base; no lo recibe armado.

### 3. Aflojar pide dos personas

Aflojar es dar de baja una restricción, subir su velocidad o achicar su tramo.

- **Una persona declara que el lugar quedó libre u ordena levantar, y otra distinta lo ejecuta en el centro de control.** Las dos quedan con nombre y hora. La precaución la fija y la levanta Vía y Obras, y el centro de control la carga (RO de Belgrano, art. 352; DSO V.13.2).
- Con velocidad cero consta además el aviso de quien figura en «Contacto», o por qué no se pudo obtener.
- Un bloqueo que puso el propio controlador, o uno automático, lo confirma una segunda persona designada.
- Si falta una de las dos, no sale la baja y sigue la restricción. **Restringir nunca espera a una segunda persona.**
- **Nada se afloja solo:** ni porque venció una fecha ni porque llegó un evento. Lo vencido sin orden de levantar sigue en el STC y aparece como «vencida, sin baja».
- Para reemplazar una restricción se confirma primero la nueva y después se baja la vieja. Bajar una no levanta otra que se superpone.

### 4. Qué se da por aplicado

- Nada, hasta que el STC lo confirma. **Sin respuesta no es rechazo:** queda «sin confirmar» y se trata como lo más restrictivo de las dos posibilidades.
- Un alta sin confirmar avisa enseguida al controlador, para que la comunique por otro medio.
- Un tramo que toca varias secciones se parte sin perder ni un metro. Si se confirma una parte, dice «aplicada en parte».
- Los reintentos llevan el mismo identificador y conservan el orden: un alta vieja no pisa una baja nueva, ni al revés.
- Una diferencia con el STC se avisa y se muestran las dos versiones. No se corrige sola ninguna.

### 5. El bloqueo de protección

Se manda como restricción de velocidad cero (REQ-TRA-020), con tres límites:

- **No impide que el STC otorgue una AUV,** y con velocidad cero el tren puede avanzar si se lo ordena el «Contacto» (BS 38, ARO, art. 12). Ningún texto dice que la sección quedó «bloqueada»: dice «restricción de velocidad cero enviada» o «confirmada por el STC».
- El «Contacto» no se inventa. Sin ese dato queda «no aplicada en el STC», con aviso inmediato.
- No reemplaza la interrupción de vía, que se pide y se confirma en el STC, y la libera quien la pidió (BS 38, ARO, art. 10). Acá solo se registra.

### 6. Lo que recibe es registro, no permiso

- Se guarda tal como llegó, también lo incoherente, que se marca.
- Ninguna respuesta ni pantalla dice «vía libre» ni «puede circular». Lo del STC sale con su hora y el estado del enlace.
- Con el enlace caído o un dato viejo dice «sin dato», nunca «libre».
- **Una AUV de contingencia es la que ya otorgó una persona** por radio o teléfono. El número que dictó se guarda como lo dictó; repetido, se acepta y se marca. El propio es el del registro y se asigna al guardar. «Vigente» quiere decir que así consta, no que el sistema la valide.

### 7. Línea degradada o enlace caído

No sale ningún envío (ADR 0019, que no cambia).

- Un alta que restringe y no salió avisa enseguida, para cargarla a mano en el STC.
- Al volver: primero se compara con el STC, después salen solas las altas que siguen vigentes, y al final una persona confirma de nuevo cada baja.

### 8. Adaptadores

- El de prueba y el simulador no se pueden montar en producción (test).
- Sin adaptador, un envío queda registrado como «no aplicada» y no se pierde.
- **Antes de conectar uno real, un responsable de seguridad ferroviaria revisa esta frontera contra el manual del STC.** La aprobación de este ADR alcanza para escribir la interfaz y probarla con el simulador, no para eso.

## Consecuencias

- Levantar una restricción necesita dos personas de guardia. Es a propósito: si falta una, la restricción sigue. Con velocidad reducida, los trenes pasan despacio; con velocidad cero, se detienen y solo avanzan con la orden del «Contacto». Por eso tiene que haber siempre dos personas disponibles.
- `trafico` y `boletines` guardan las dos personas y sus horas, y `stc` las exige para mandar una baja.
- Que sean personas distintas, y no solo funciones distintas, es una lectura propia. **A validar con el asesor.**
- El texto de REQ-STC-004 no cambia: lo que se suma va en los criterios de las tareas.
