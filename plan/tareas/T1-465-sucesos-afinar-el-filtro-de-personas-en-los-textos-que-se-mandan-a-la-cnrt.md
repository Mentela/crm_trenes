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

- **Plan:** un test en rojo por cada caso del criterio, el cambio en `src/dominio/personasEnTextos.ts` y una comparación del filtro de antes contra el nuevo. No cambió nada fuera de ese archivo, su test y `SPEC.md`.
- **Teléfonos.** Un número escrito sin espacios en el campo de contacto, de 6 a 13 dígitos, es un teléfono entero: se buscan sus seis últimos dígitos aunque los demás del campo admitan repartirse de otra forma. También cubre los locales de seis dígitos («3476 421234 421235 421236»), que se escapaban igual.
- **Tren, km y locomotora.** El número que los sigue en el nombre deja de ser un código. Se sigue reservando si el texto lo da como legajo («legajo 3045») o nombra además a alguien, en cualquier orden y en cualquier parte del texto («Tren 3045: el maquinista…», «la víctima del km 210», «quien llevaba el tren 3045»), si lo pone en el lugar de una persona («citar al 3045»), si tiene siete dígitos o más, y detrás de «de tren» o «jefe tren», que son la función: «Jefe de tren 1234» trae un legajo. Con «trenes 3045 y 3047» el segundo se sigue reservando.
- **Legajo, leg, DNI y CUIL.** No identifican dentro de un nombre; tampoco CUIT, «nro» y «locomotora», que tapaban igual. En un domicilio no cambió nada: «Kilómetro 5» puede ser todo lo que hay.
- **Punto, coma o punto y coma detrás del cargo.** Corta si lo que sigue es una cantidad («; 45 días»). «Legajo del maquinista, N.º 45», «, L-45» y «, 45.» nombran un legajo y se siguen reservando.
- **Domicilio.** El número de uno o dos dígitos que sigue a la altura, y el de «piso N° 3», dejan de contar solo donde el texto cuenta algo con ellos («3 durmientes», «3 m») o numera otra cosa («vía 3», «3 de mayo»). Escritos de cualquier otra forma se reservan («3 esquina Mitre», «Mitre y la 3», «Mitre P. 3», «Mitre 3»).
- **Tests existentes:** no cambió ningún assert. Los que cargan «Legajo 1234», «Legajo 45» y «Pérez DNI 30123456» quedan iguales y, como la palabra ya no cuenta, solo pasan por el número; los nuevos comprueban que otro número con la misma palabra no reserva.
- **Comparación del filtro de antes contra el nuevo** (corpus generado, fuera del repo). Corpus combinado: 208.890 pares de dato cargado y texto, 9.746 diferencias, agrupadas por texto y revisadas por grupo. Las que dejan de reservarse son: la palabra «legajo», «leg», «DNI», «CUIL» o «locomotora» sola o con el número de otro; el número de un tren, un km o una locomotora sin una función ni la palabra «legajo»; una cantidad detrás del cargo, y un piso o una calle que cruza usados como cantidad o como altura de otra casa («Mitre 3» por «Mitre 742 entre 3 y 4»). Las demás se reservan ahora y antes no: los teléfonos y la función con el número de un tren o un km. Corpus al azar con textos que nombran a la persona: 22.403 pares encontraron un error, «Mitre 2 E» por «Mitre 742 2 E, 1878 Quilmes», corregido con su test en rojo; con otra semilla y ya corregido, en 22.379 pares ninguno dejó de reservarse.

- **Corrección tras la revisión de la PR #487.** La primera versión solo reservaba la función pegada al tren y unas pocas formas de escribir un piso o una esquina: dejaba pasar «Tren 3045: el maquinista pasó la señal en rojo» o «Vive en 3 esquina Mitre». Se invirtieron las dos reglas, con sus tests en rojo antes. Las cifras del punto anterior son de esa primera versión. La comparación se repitió con textos de esas formas (11.781 pares de tren o km y 37.653 de domicilio): lo que dejó de reservarse fueron plurales inventados por el generador («peatóns») y el número 1 seguido de otra palabra, que se corrigió después con su test.

### Qué queda sin cumplir o sin probar

- Un texto que nombra a alguien solo por el tren, sin decir que hay una persona («negligencia en el tren 3045»), ya no se reserva: es lo que pide el criterio. Tampoco si lo dice con una palabra que el filtro no conoce («el novato del tren 3045»).
- Al revés, «Demora del tren 3045 por la descompostura de un pasajero» se reserva con «Conductor del tren 3045» cargado, aunque hable de otra persona: ante la duda, reserva.
- Un piso o una calle que cruza seguidos de un plural que no está en el domicilio cargado se toman como cantidad («Vive en Mitre 3 Morris»).
- Una calle que cruza de tres dígitos («Mitre 742 entre 120 y 121») sigue reservando «Reponer 120 durmientes en la estación Mitre», porque puede ser la altura. Lo mismo dos números cortos si la altura también es corta («Mitre 5 entre 3 y 4»).
- Tres teléfonos locales de seis dígitos escritos con espacios («3476 42 1234 42 1235 42 1236») no se separan todos: el del medio puede pasar.
- Un nombre que es solo una función («Conductor») sigue reservando los textos que la usan, como antes.
- La revisión la hizo el mismo agente sobre el diff, con el rol de `delta4c-dev`: no había herramienta para lanzar subagentes, así que no fue en contexto limpio.

## Para la revisión final

- **Tema:** 3. Datos personales y reservados
- **Prioridad:** alta
- **Qué cambió:** el filtro que tapa las causas y las medidas del registro semestral a la CNRT reconoce cada teléfono de un campo con varios y deja de tapar textos que solo comparten con la persona una palabra como «legajo» o «DNI», el número de un tren, un km o una locomotora, una cantidad detrás de «legajo del maquinista;» o el piso y las calles que cruzan de su domicilio. No cambió ningún assert de tests existentes.
- **Por qué es sensible:** lo que el filtro no tapa sale de la empresa en un documento que no se puede modificar (Ley 25.326, arts. 4 y 10); lo que tapa de más llega a la CNRT como «[reservado]».
- **Qué mirar:** ¿se acepta que, con «Conductor del tren 3045» cargado como persona, salga «Demora del tren 3045» y se reserve todo texto que lleve ese número y nombre a alguien («Tren 3045: el maquinista…», también «Demora del tren 3045 por un pasajero»)? ¿Y que quien emite siga leyendo todas las causas y las medidas antes de enviar, porque el filtro no reconoce a quien se nombra solo por su tren o con una palabra que no conoce?
- **Si está mal:** se cambia la regla en `modulos/sucesos/src/dominio/personasEnTextos.ts` antes del primer envío real. Un documento ya emitido no se modifica: se emite otro con otra fecha de corte.
