---
id: T1-72
titulo: Sucesos: plantillas versionadas del parte diario y del registro semestral y su envío con constancia a la CNRT
etapa: 1
modulo: modulos/sucesos
estado: hecha
depende: [T1-37, T1-38, T1-39, T1-40, T1-142, T1-145, T1-349]
requisitos: [REQ-SUC-014, REQ-SUC-015, REQ-SUC-018]
requiere_humano: true
---

## Objetivo

Emitir el parte diario y el registro semestral con plantillas versionadas de `@crm/informes` sobre el contenido de T1-36, y registrar su envío a la CNRT con hora y constancia. Es una presentación ante la autoridad: la aprueba una persona.

## Criterio de aceptación

- Los campos y el orden del registro salen de una plantilla versionada; cambiarla no altera los ya emitidos, que se regeneran idénticos con su versión.
- El PDF del parte diario se arma con el contenido corregido por T1-142 (sin el tope de 1000 sucesos abiertos, con la forma que eligió: paginado o novedades del día separadas de los abiertos anteriores) y el registro con la fila al corte de T1-142.
- Regenerar el registro con la misma versión y corte da el mismo archivo (huella igual).
- El envío del parte y del registro queda con hora y constancia (huella del archivo) y cumple sus relojes y la alerta de día sin parte.
- Las rutas por suceso carga el suceso en el caso de uso y llama `exigir(usuario, accion, { tipo: "suceso", id, empresa, linea, ramal })` antes de leer o escribir y los listados filtran con `filtroDeAlcance`, como T1-22, con un test donde un usuario de otra empresa recibe 404.
- Pasa REQ-SUC-014 a `Estado: hecho` (es la última tarea del grafo que lo cubre; antes: T1-36), con al menos un test que lo nombra en el título.
- Pasa REQ-SUC-015 a `Estado: hecho`, con al menos un test que lo nombra en el título.
- Pasa REQ-SUC-018 a `Estado: hecho` (es la última tarea del grafo que lo cubre; antes: T1-36), con al menos un test que lo nombra en el título.

## Fuentes

- [plan/requisitos/SUC.md](../requisitos/SUC.md)
- `plataforma/informes` (plantilla de parte diario de ejemplo)
- C:/Users/loren/Proyectos/demo_trenes/api/src/servicios/plantillas.ts
- Técnico 8.4.1; SO-PE-001 formulario /01

## Notas

- Creada por T0-30 (planificación de la etapa 1). `requiere_humano: true`: es una hoja del grafo (ninguna tarea automática depende de ella) y va después de las tareas automáticas de su módulo.
- Ajustada por T1-139 (revisión de la PR #162): depende de T1-142 (contenido del parte sin tope, fila del registro al corte, plazo de remisión) y de T1-145 (el worker corre la alerta del día sin parte y el reloj de remisión), para que el cierre de REQ-SUC-014 y REQ-SUC-018 quede en la última tarea.
- Ajustada por [T1-371](T1-371-plan-seguimientos-de-la-391-la-404-y-la-tanda-10.md) (2026-12-22): depende de [T1-349](T1-349-sucesos-el-cursor-del-parte-diario-respeta-el-alcance-y-no-depende-de-la-fila-actual.md). El parte que se envía a la CNRT se arma sobre el parte paginado, y hoy su cursor puede repetir u omitir un suceso y revelar uno fuera del alcance (revisión de la PR #364).
- Ajustada por la revisión de la PR #40: autorización por recurso (`config.permiso` solo mira el rol; el alcance sobre el recurso lo aplica el caso de uso, `plataforma/identidad/src/plugin.ts`).

### Qué se hizo (2026-12-24)

- **Emisión.** `POST /sucesos/documentos-a-la-cnrt` emite el parte de un día o el registro de un semestre ya terminados, de una línea entera, con dos plantillas versionadas propias del módulo (`parte-diario-de-novedades` y `registro-semestral-de-sucesos`, versión 1). No se usó `parte-diario` de `plataforma/informes`: es un ejemplo con campos de texto libre que el parte de T1-142 no tiene. Todo el período se lee en una sola transacción de lectura, sin páginas ni topes (probado con 1.005 sucesos en cada documento).
- **Sucesos de todas las empresas.** El documento lleva todos los sucesos de la línea en el período, también los que cargó un subcontratista o un operador (técnico 8.4.1; contrato 24); su empresa es el concesionario obligado. Lo emite solo un usuario del concesionario con todas las empresas (`*`) y la línea entera en su alcance: con menos, 403 con el motivo, nunca un documento parcial. Cada empresa numera sus sucesos por su cuenta, así que dos pueden ser «BEL-2027-0001»: el que cargó otra sale con ella al lado («BEL-2027-0001 (contratista-norte)»). La primera versión de esta PR los dejaba afuera sin avisar.
- **Qué se guarda: las dos cosas.** El contenido emitido (JSON canónico, en `informes.emitidos`) y el PDF (almacén con bloqueo de objetos). El PDF es lo que se mandó. El contenido hace falta para regenerarlo y probar que la huella es la misma aunque después cambien los sucesos: con el archivo solo no se podría regenerar, y con el contenido solo dependería de que la biblioteca que arma el PDF no cambie. La verificación no relee los sucesos.
- **Una corrección sale con otro corte.** Con el mismo corte y la misma versión de plantilla se devuelve el documento ya emitido. El corte decide qué sucesos entran (los cargados hasta esa hora); un campo corregido entre el corte y la emisión sale con el valor de la hora de emisión, que el documento muestra como «Fecha de emisión». Para fotos de cada campo al corte haría falta historial de ediciones del suceso, que hoy no existe.
- **Línea.** El encabezado lleva el nombre de la línea («San Martín»), guardado en los datos emitidos: si cambia, lo ya emitido se regenera igual. Una línea que no es de la concesión da 422 antes de leer los sucesos y de generar el PDF. Las tres líneas están en `src/dominio/lineas.ts`: el alta de un suceso no las comprueba, y red ferroviaria tiene la lista pero no la publica en sus contratos ni en `ConsultasDeRed`. Un test comprueba que coincida con la de `@crm/ui`.
- **Tope de documentos.** Hasta 50 por empresa, línea, tipo y período, contando todas las versiones y cortes; después, 409 `demasiados-documentos`. El pliego no fija un número. Se eligió 50, el mismo tope que los envíos de un documento, porque una rectificación real son unos pocos cortes y así sobra lugar, pero un cliente que reintenta con el corte en «ahora» deja de llenar un almacén que no se puede vaciar. Se comprueba antes de leer y otra vez dentro de la transacción. Pedir un corte ya emitido lo devuelve también con el tope alcanzado. Si un período llegara a 50 y hubiera que rectificarlo, hay que subir la constante.
- **Envío.** Anota que una persona lo mandó; el sistema no manda nada (el criterio pide hora y constancia, no el envío automático). Exige la huella del documento, un canal escrito, a quién, la constancia y una hora con zona desde el minuto de la emisión hasta 15 minutos después de ahora. Ese margen es el mismo de los demás envíos de sucesos (`MARGEN_DE_REGISTRO_MS`), por si el reloj de quien carga adelanta: una hora declarada hasta 15 minutos en el futuro se acepta y queda como la hora en que cumplió. El envío, su auditoría y su evento van en la misma transacción.
- **Hora declarada.** Se trata como el hecho relevante (T1-172 y T1-358; decisiones del 2026-12-18 y del 2026-12-22): cargado hasta 15 minutos después cumple a la hora declarada; más tarde, a la del registro. Si por eso queda fuera de plazo, trae el archivo que lo prueba y la hora declarada estaba en plazo, queda a validar por un Jefe de UP de la línea que no lo registró. Esas decisiones hablan del contrato 24.3.1; acá se aplican por analogía, porque la demora del registro también se multa por día (anexo IV 5.5) y el parte es diario (SO-PE-001 V.1.12). Va a la revisión final.
- **Datos personales (Ley 25.326; SO-001 IV.3.1.4).** El parte no lleva textos libres ni personas, solo cantidades de víctimas. Del registro, la causa o la medida que contiene un nombre, documento, legajo, contacto o domicilio cargado como persona de ese suceso sale «[reservado]», también si está escrito distinto de como se cargó: cualquier palabra del nombre en cualquier orden («Pérez, Juana» o el apellido solo), y el documento, el legajo o el contacto con otra puntuación («30.123.456», «L1234»), o la altura con cualquiera de las palabras de la calle («San Martín al 742», «Mitre 742» por «Av. Bartolomé Mitre 742»), y cada teléfono, documento o legajo por separado si un campo trae varios; la emisión lo dice en `textosReservados`. Ante la duda reserva: un apellido que también es una palabra común («Puente», «Cruz») reserva los textos que la usan. No reconoce un error de tipeo, un apodo, un apellido escrito solo que tiene dos letras o es una palabra de función o de domicilio («Guarda», «Casa»), un domicilio sin altura escrito a medias, un legajo de uno o dos dígitos sin la palabra «legajo» delante («el maquinista 45») ni a alguien que no esté cargado en el suceso: antes de enviarlo, una persona tiene que leer todas las causas y las medidas, no solo las de `textosReservados`. Las comunicaciones y el fundamento de una validación siguen con la comparación de T1-172, que rechaza el texto a quien lo escribe.
- **Quién.** Emite, registra el envío y ve a quién se mandó, la constancia y su archivo solo el concesionario de esa empresa, sin otro rol incompatible (contrato 7.6.5.1 y 7.2.10.2). La CNRT y quien vea todas las empresas y la línea entera leen el documento y el estado. Un usuario limitado a unas empresas, aunque sea la del documento, o a unos ramales, recibe 404 y un listado vacío, y la exportación del módulo no le lleva esas filas.
- **Plantilla del registro, versión 1 corregida.** Los metros de vía dañada van con un decimal (0,4 salía «0 m») y, si faltan, «sin dato»; una interrupción sin normalizar al corte dice «Interrumpe la circulación: sin normalizar al corte». Se corrigió la versión 1 y se cambió su huella fija en el test porque todavía no se emitió ningún documento real; la del parte no cambió. Desde la primera emisión real, todo cambio va en una versión nueva.
- **Alertas.** No cambiaron: ya leían `envios_a_la_cnrt`. Un envío registrado apaga la alerta aunque haya cumplido tarde; si cumplió se ve en `remision`.
- **Asserts cambiados en tests existentes.** Uno: la lista exacta de rutas de `src/http/plugin.test.ts` suma las ocho nuevas. En `src/http/parteYRegistro.test.ts` y `src/db/parteYRegistro.test.ts` cambian solo los datos que insertan envíos con SQL (ahora un envío exige su documento y su constancia); sus asserts quedan iguales.
- La migración 0031 agrega columnas obligatorias a `envios_a_la_cnrt`. Nada escribía esa tabla; si alguna base tuviera filas, la migración falla en lugar de inventarles una constancia.

### Qué queda sin cumplir o sin probar

- **Pantalla.** Esta PR es solo de API: las pantallas del parte y del registro todavía no emiten ni registran el envío. Se propone una tarea «Sucesos: emitir, enviar y validar desde las pantallas del parte diario y del registro semestral».
- **Archivo del acuse de hasta 700 KiB.** Entra en el cuerpo común de la API (1 MiB). Aceptar más exige sumar la ruta a la lista de cuerpos grandes de `apps/api/src/topeDeCuerposGrandes.test.ts`, que es de otro módulo: se propone como tarea aparte.
- **Informe conjunto (técnico 8.3.6).** El registro dice si está firmado y qué versión es, pero no lo adjunta: eso es de T1-74. Hasta entonces hay que adjuntarlo a mano al enviar el registro.
- **Un envío que no se puede anular.** Si se registró mal o el correo rebotó, el envío queda, la remisión figura cumplida y la alerta queda apagada. Se propone una tarea «Sucesos: anular un envío a la CNRT mal registrado o rebotado, con motivo y sin borrarlo, y volver a encender la alerta».
- **Envío a las áreas.** La obligación de REQ-SUC-018 nombra también a las áreas internas; su criterio de aceptación no, y esta tarea no lo registra.
- **Plazo del registro.** Sigue en 30 días corridos; lo cambia T1-275.
- REQ-SUC-030 (el reloj de la aseguradora corre desde el primer parte enviado) es de T1-74, que puede leer `envios_a_la_cnrt` y los sucesos de cada documento.
- Un archivo subido cuyo registro falla después queda en el almacén sin fila que lo nombre, como el PDF de un informe.
- La revisión de código y de seguridad se hizo en la misma sesión, con los roles de `delta4c-dev`, porque no había herramienta para lanzar subagentes: no fue en contexto limpio. Encontró y se corrigió que la búsqueda de datos reservados usaba un parámetro por suceso y fallaba pasados los 65.535.
- **Última revisión (2026-12-24), cada arreglo con su test visto en rojo:** un legajo de menos de cuatro dígitos se reconoce detrás de la palabra «legajo», también con «n.º», letras, ceros o en una lista, y «L 123» con espacio; una altura de un dígito cuenta como domicilio; un envío repetido responde 409 antes de subir el acuse, que no se podría borrar.
- **Revisión independiente de la PR (2026-12-24), cada arreglo con su test visto en rojo:** los sucesos de todas las empresas y quién emite y lee; un domicilio escrito con solo parte de la calle; varios teléfonos, documentos o legajos en un campo; «Legajos Nros. 12 y 45», «legajo personal 45», «legajos 12-45» y «legajo 1045» por el «1045-2»; los dos textos de la plantilla. Dos asserts de tests de esta misma PR fijaban lo contrario y cambiaron: el parte lleva ahora el suceso de la otra empresa, y emitir limitado a un ramal da 403 en lugar de 404.

## Para la revisión final

- **Tema:** 2. Plazos y comunicaciones a la CNRT, el Concedente y la AC
- **Prioridad:** alta
- **Qué cambió:** el sistema emite el parte diario y el registro semestral en PDF con plantilla versionada, y guarda la constancia de que una persona los envió a la CNRT.
- **Por qué es sensible:** son presentaciones ante la autoridad. La demora del registro cuesta 100 UP por día y uno incompleto cuenta como no presentado (anexo IV 5.5; contrato 24), y el registro lleva textos libres que pueden nombrar personas.
- **Qué mirar:** ¿se acepta que un envío cargado después del plazo, con un archivo que lo prueba y una hora declarada en plazo, lo apruebe o rechace un Jefe de UP de la línea que no lo registró, como ya se decidió para el hecho relevante, y que una causa o una medida con datos personales salga como «[reservado]» en el registro? La búsqueda prefiere reservar de más (un apellido que es también una palabra común reserva la causa entera) y aun así no reconoce errores de tipeo, apodos, un legajo de uno o dos dígitos sin la palabra «legajo» ni personas no cargadas: ¿alcanza con que quien emite lea todas las causas y medidas antes de enviarlo? El documento lleva los sucesos que cargaron todas las empresas de la línea, con el nombre de la que cargó cada suceso ajeno al lado del número, y lo emite y lo lee solo quien las ve todas: ¿está bien? Un envío mal registrado o rebotado no se puede anular y deja apagada la alerta hasta que se haga la tarea propuesta: ¿se acepta mientras tanto?
- **Si está mal:** se pide una tarea que cambie quién valida o qué texto sale, con una versión nueva de la plantilla; lo ya emitido no se modifica y se corrige emitiendo otro documento con otra fecha de corte.
