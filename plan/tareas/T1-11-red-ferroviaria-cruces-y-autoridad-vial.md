---
id: T1-11
titulo: Red ferroviaria: condición legal de los cruces y autoridad vial de cada paso a nivel
etapa: 1
modulo: modulos/red-ferroviaria
estado: hecha
depende: [T1-10]
requisitos: [REQ-RED-014, REQ-RED-015]
requiere_humano: false
---

## Objetivo

Registrar la condición legal de cada cruce (autorizado, no autorizado, sin dato) con las acciones legales y la autoridad vial de cada PaN vehicular, base de la exposición del anexo IV 5.3.3 y del reclamo de pago por las señales.

## Criterio de aceptación

- Un paso vehicular no autorizado sin acción legal registrada (fecha, tipo y constancia) aparece en el listado de exposición con 10.000 UP; registrar la acción lo saca del listado.
- Cada PaN vehicular tiene su autoridad vial o «sin dato»; el listado por autoridad vial devuelve los PaN con P.1 y P.3 colocadas por el concesionario y la fecha de colocación.
- La baja de un cruce conserva su historia (la baja por el cierre que informa sucesos es T1-41).
- Deja REQ-RED-014 en `Estado: en-curso`, con sus tests nombrándolo: lo pasa a `hecho` T1-41.
- Pasa REQ-RED-015 a `Estado: hecho`, con al menos un test que lo nombra en el título.

## Fuentes

- [plan/requisitos/RED.md](../requisitos/RED.md)
- Anexo IV 5.3.3; SO-PE-001 V.3.3.4
- Técnico 25.3.10.4 y 27.10.3 a 27.10.6 (Dto. 747/1988)

## Notas

- Creada por T0-30 (planificación de la etapa 1).

### Plan (T1-11)

1. Dominio puro con tests: `src/dominio/condicionLegal.ts` (condición `autorizado` con antecedente o `no-autorizado`, acción legal con fecha, tipo y constancia, regla `expuestoSinAccionLegal` y multa de 10.000 UP del anexo IV 5.3.3) y `src/dominio/autoridadVial.ts` (nivel nacional, provincial o municipal con nombre, colocación de P.1 o P.3 con fecha y constancia, agrupación por autoridad).
2. Migración `0011-condicion-legal-y-autoridad-vial.sql`: `condiciones_legales_de_pasos` y `autoridades_viales_de_pasos` versionadas (exclusión por PaN y vigencia, cambio que las respalda), `acciones_legales_de_pasos` y `senales_colocadas_en_pasos` que solo se agregan, y `pasos_a_nivel.vigente_hasta` para la baja (trigger `baja`, el resto sigue sin pisarse); test de la base.
3. Aplicación: `aplicacion/condicionLegal.ts` (`cambiarCondicionLegalDePasoANivel`, `registrarAccionLegalDePaso`, `condicionesLegalesALaFecha`, `pasosNoAutorizadosExpuestos`, `historiaLegalDelPasoANivel`), `aplicacion/bajaDePasoANivel.ts` (`darDeBajaPasoANivel`) y `aplicacion/autoridadVial.ts` (`asignarAutoridadVialDePaso`, `registrarSenalColocada`, `autoridadesVialesALaFecha`, `versionesDeAutoridadVial`, `reclamoPorAutoridadVial`); cada escritura con el candado del PaN, audita y publica su evento.
4. Contratos (tipos y cinco eventos nuevos), SPEC.md y arquitectura.

### Hecho (T1-11)

- Migración `modulos/red-ferroviaria/db/migraciones/0011-condicion-legal-y-autoridad-vial.sql` con su test `src/db/condicionLegal.test.ts`.
- Dominio `src/dominio/condicionLegal.ts` y `src/dominio/autoridadVial.ts`, con tests.
- Casos de uso en `src/aplicacion/condicionLegal.ts`, `bajaDePasoANivel.ts` y `autoridadVial.ts`, con tests de integración contra la base (`condicionLegal.test.ts`, `autoridadVial.test.ts`); exportados en `aplicacion/index.ts`.
- Eventos nuevos (versión 1, documentados en SPEC.md): `condicion-legal-de-paso-cambiada`, `accion-legal-de-paso-registrada`, `paso-a-nivel-dado-de-baja`, `autoridad-vial-de-paso-asignada` y `senal-de-paso-colocada`.
- Decisiones: «sin dato» de la condición y de la autoridad es no tener versión ese día; solo se exponen los pasos de tipo `vehicular` (uno de tipo «sin dato» no se multa sin relevarlo); una acción legal cuenta desde su fecha, aunque sea anterior al registro de la condición; el tipo de acción y la constancia son texto libre porque el pliego no los enumera («Interpretación: validar con el asesor»); el «cruce irregular» del SO-PE-001 se registra como `no-autorizado`; la autoridad vial no se asigna a un PaN peatonal, pero sí a uno de tipo «sin dato», que también sale en `autoridadesVialesALaFecha`; la colocación de P.1 y P.3 es un hecho aparte de la presencia versionada en los atributos (`cambiarAtributosDePasoANivel`), que no se toca; el listado por autoridad usa la autoridad del día consultado y solo los PaN que rigen ese día (para reclamar lo colocado en un PaN dado de baja se consulta a una fecha anterior a la baja).
- Sin rutas HTTP ni pantallas (las del módulo empiezan en T1-15 y T1-16): no aplica e2e.
- Verificación: `DATABASE_URL=postgres://crm:crm@localhost:5432/crm_t1_11 pnpm verificar` en verde (lint, tipos, límites, trazabilidad y 250 archivos de test con cobertura).
- Revisión: en esta sesión no hay herramienta para lanzar subagentes; la revisión con los criterios de `revisor-codigo` y `revisor-seguridad` la hizo el mismo agente sobre el diff. Ajustes que salieron de ahí: agrupar acciones y colocaciones por PaN con un `Map` (evita un recorrido cuadrático con miles de PaN) e incluir los PaN de tipo «sin dato» en el listado de autoridades, coherente con que se les pueda asignar una. Sin hallazgos de seguridad: SQL parametrizado (los nombres de tabla de la baja son constantes), sin DELETE para `crm_app`, candado por PaN y exclusión en la base.
- REQ-RED-015 pasa a hecho; REQ-RED-014 queda en curso con sus tests (la baja por el cierre que informa SUC la cierra T1-41).
