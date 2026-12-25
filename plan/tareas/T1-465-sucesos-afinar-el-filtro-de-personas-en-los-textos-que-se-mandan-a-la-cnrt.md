---
id: T1-465
titulo: Sucesos: afinar el filtro de personas en los textos que se mandan a la CNRT
etapa: 1
modulo: modulos/sucesos
estado: hecha
depende: [T1-72]
requisitos: [REQ-SUC-014]
requiere_humano: true
---

## Objetivo

[T1-72](T1-72-sucesos-parte-y-registro-envio.md) reserva las causas y las medidas que nombran a una persona cargada en el suceso (`src/dominio/personasEnTextos.ts`). Quedan casos raros: en uno pasa un teléfono; en los demás se tapa de más y la CNRT recibe menos de lo que corresponde. **Tiene que estar antes del primer envío real a la CNRT.** La lectura de causas y medidas antes de enviar sigue siendo obligatoria.

## Criterio de aceptación

- Con tres teléfonos en el campo («341-555-0101 555 0202 555 0303»), «Se llamó al 555-0101» se reserva, y también con los otros dos.
- «Conductor del tren 3045» en el nombre no tapa «Demora del tren 3045»: un número que sigue a tren, km o locomotora no es un código personal.
- «Legajo 1234» o «Pérez DNI 30123456» en el nombre no tapan un texto que solo dice «legajo» o «DNI»: legajo, leg, dni y cuil no identifican. El número sí, y los tests que hoy los nombran lo comprueban por el número.
- En «legajo del maquinista; 45 días», un punto, una coma o un punto y coma después del cargo corta: 45 no se toma como legajo.
- «Mitre 742 entre 3 y 4», «Mitre 742, piso N° 3» y «Mitre 742 2 B» no tapan «Reponer 3 durmientes en la estación Mitre», ni con 4 ni con 2. El domicilio completo se sigue reservando.
- Ningún caso que hoy se reserva por nombrar a una persona deja de reservarse. Los tests existentes no se aflojan.
- Tests vistos en rojo por cada caso. `SPEC.md` al día. `pnpm verificar` en verde.

## Fuentes

- Ley 25.326, arts. 4 y 10; técnico 8.4.1; REQ-SUC-014.

## Notas

- **Sensible:** datos personales que salen de la empresa. Prioridad media.
- Pedida por la sesión de revisión en la PR #454, 2026-12-25.

### Qué se hizo (2026-12-25)

- **La regla.** Se reserva todo lo que reservaba el filtro anterior, salvo que cada aparición del dato caiga en un contexto de una lista cerrada y corta. Si falta una palabra en esa lista, se tapa de más. Las dos primeras versiones de la PR #487 hacían lo contrario, decidían cuándo reservar con listas de palabras que nombran a alguien, y cada palabra que faltaba dejaba salir a una persona («Citar a 3045», «legajo del conductor, 45 fue suspendido»). Esas listas se sacaron.
- **Los cuatro contextos**, en `src/dominio/personasEnTextos.ts`:
  - *Número de tren, km o locomotora.* No se reserva si en el nombre sigue a una de esas palabras, en el texto también, y el resto del texto son solo palabras de `PARTE_SOBRE_EL_SERVICIO` (demora, falla, rotura, vía, señal, fechas, horas, cantidades). En «guarda tren 1234», «jefe de tren 1234» y «maquinista de locomotora 1234» el número puede ser el legajo y se reserva siempre.
  - *Cantidad detrás de «legajo del» y el cargo.* Hace falta el punto, la coma o el punto y coma, y una unidad de `UNIDADES` pegada al número («; 45 días»). Vale solo para legajos de uno o dos dígitos: uno más largo se busca en todo el texto.
  - *Cantidad que coincide con un número del domicilio.* Solo números de uno o dos dígitos con una unidad de la misma lista, al principio del texto o detrás de una palabra de `ANTES_DE_UNA_CANTIDAD` («Reponer 3 durmientes»).
  - *Las palabras «legajo», «leg», «DNI» y «CUIL»* del nombre, y los plurales de las dos primeras, si el texto no lleva el número que rotulan (`tieneNumeroRotulado`). Si lo lleva en cualquier lugar, se reserva sin mirar qué función o qué palabra hay en el medio. En un domicilio no cambió nada.
- **Teléfonos.** Si el campo pasa de 13 dígitos, cada número de 6 a 13 dígitos escrito sin espacios se busca además por sus seis últimos. Con menos dígitos no, porque puede ser la mitad de uno: «341555 0101» ya no tapa «km 341,555».
- **Tests.** Ningún assert de los que había antes de esta tarea cambió. De los que agregó esta misma PR, cinco pasaron de «no se reserva» a «se reserva», que es más estricto: «Choque del tren 3045 con un auto» y, con el domicilio «Mitre 742 entre 3 y 4», «Cortar la vía 3…», «Cortar las vías 3 y 4…», «…el 3 de mayo» y «…a las 3» en la estación Mitre. Pedían contextos que la lista no admite. Los textos de la revisión se vieron en rojo antes del cambio. Un test de propiedad cruza cada forma de nombrar a la persona con preposiciones, verbos, adjetivos y funciones que el filtro no conoce («novato», «despachador», «suicida», «dotación») y exige que todos se reserven.
- **Una fuga más, corregida.** Los revisores de la tercera versión encontraron que, con «Legajo 45» en el nombre, dejaban de reservarse «Citar al 45 y archivar en su legajo» y «el legajo del suplente 45», porque la palabra se descartaba sin mirar si el número estaba en el texto. La comparación de abajo no lo había visto: probaba solo funciones conocidas. Se corrigió, con 69 tests nuevos; 62 fallaban antes del cambio. Se repitió la comparación con números de uno a ocho dígitos, cinco rótulos y ocho funciones, casi todas desconocidas para el filtro: 339.570 pares. Los únicos textos con el número de la persona que dejan de reservarse son los de «legajo del maquinista; 45 días»; los demás no llevan su número. En esos textos con un rótulo se reserva más que antes.
- **Comparación con el filtro de `origin/desarrollo`** (fuera del repo): 1.709.400 pares de dato cargado y texto, generados por recorrido completo. Los que dejan de reservarse se revisaron por dato cargado, con una muestra de cada grupo, y son de los cuatro contextos; los de los seis nombres con «legajo», «leg», «DNI» o «CUIL» se clasificaron todos con un programa. Se reservan ahora y antes no 3.330, todos por los teléfonos.

- **Última ronda de la sesión de revisión (PR #487).** Cuatro casos que el filtro de `origin/desarrollo` reservaba y esta PR dejaba salir, corregidos con sus tests: una terminación que empieza con cero («DNI terminado en 056»); el mismo número una vez como cantidad y otra como quien es («legajo del maquinista, 45 días de suspensión para el maquinista 45»); un número en letras en una sola palabra («cuarentaicinco», «dosmil»), y la unidad del domicilio con otra grafía («a unos 45 kilómetros» con «Ruta 11 km 45»). Además se reserva «legajo del suplente 45» con el legajo en su propio campo, que antes tampoco se tapaba: solo si el número va pegado a la función y no lo sigue una unidad. Las funciones nuevas están en `OTRA_FUNCION`, aparte de `CARGO`, porque `CARGO` también decide qué cantidad sale. En 471.319 pares de una muestra, ningún texto que reservaba la versión anterior de la PR deja de reservarse.

### Qué queda sin cumplir o sin probar

- No se reconoce el número del nombre cargado en letras («Legajo cuarenta y cinco»), partido («4-5», «1 23») o solo con su terminación («DNI terminado en 456») si el texto lo trae entero.
- Las terminaciones de dos dígitos («DNI terminado en 85») antes se tapaban y ahora salen.
- No se reconocen las iniciales («J. P.») ni un legajo en romanos, en ordinal o con dígitos que no sean los comunes.

- Se tapa de más: con «Conductor del tren 3045» cargado se reserva toda causa que lleve ese número y una palabra fuera de la lista («Demora del tren 3045 en Rosario», «Choque del tren 3045 con un auto»). Si llegan demasiados «[reservado]» a la CNRT, se agrega la palabra a la lista.
- Con «Mitre 742 entre 3 y 4», «Cortar la vía 3 de la estación Mitre» se reserva, como antes. También «Reponer 120 durmientes en la estación Mitre» con «Mitre 742 entre 120 y 121», porque tres dígitos pueden ser la altura.
- Dos teléfonos partidos así, «341555 0101 341555 0202», tapan «km 341,555», que antes salía.
- Tres teléfonos locales de seis dígitos escritos con espacios («3476 42 1234 42 1235 42 1236») no se separan todos: el del medio puede pasar.
- Sigue saliendo, como antes, un legajo de uno o dos dígitos cargado en su propio campo si el texto pone en el medio una palabra que el filtro no conoce («legajo del novato 45»): ahí no hay un rótulo en el nombre.
- Sigue saliendo, como antes, quien se nombra sin un dato cargado («el novato del ramal»), o por un tren o una locomotora de uno o dos dígitos («el maquinista del tren 45» con «Conductor del tren 45»).
- «Falla del tren 3045» sale aunque la falla haya sido de quien lo conducía: el texto no lo dice.
- La tercera versión la miraron dos revisores en contexto limpio, y se corrigió lo que encontraron.

## Para la revisión final

- **Tema:** 3. Datos personales y reservados
- **Prioridad:** alta
- **Qué cambió:** el filtro que tapa las causas y las medidas del registro semestral a la CNRT reconoce los teléfonos de un campo con tres o más y deja de tapar cuatro cosas, y ninguna más: el número de un tren, un km o una locomotora en un texto que solo habla del servicio; una cantidad detrás de «legajo del maquinista;»; una cantidad que coincide con el piso o la calle que cruza de un domicilio, y las palabras «legajo», «leg», «DNI» y «CUIL» sin el número de la persona.
- **Por qué es sensible:** lo que el filtro no tapa sale de la empresa en un documento que no se puede modificar (Ley 25.326, arts. 4 y 10); lo que tapa de más llega a la CNRT como «[reservado]».
- **Qué mirar:** ¿se acepta que dejen de taparse textos como «Demora del tren 3045 por rotura de riel» (con «Conductor del tren 3045» cargado), «Revisar el legajo del maquinista; 45 días» (con el legajo 45) y «Reponer 3 durmientes en la estación Mitre» (con «Mitre 742 entre 3 y 4»)? Ante la duda se tapa de más: «Choque del tren 3045 con un auto» sale «[reservado]». ¿Y que quien emite siga leyendo todas las causas y las medidas antes de enviar, porque el filtro no reconoce a quien no está cargado ni un dato mal escrito?
- **Si está mal:** antes del primer envío se cambia la lista en `modulos/sucesos/src/dominio/personasEnTextos.ts`. Un documento ya emitido no se puede corregir: solo se reemplaza por otro, emitido con otra fecha de corte, y lo que salió ya salió.
