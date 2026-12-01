---
id: T1-73
titulo: Sucesos: comunicaciones con constancia del hecho relevante, del arrollamiento y del informe de pasajeros
etapa: 1
modulo: modulos/sucesos
estado: hecha
depende: [T1-37, T1-38, T1-39, T1-40]
requisitos: [REQ-SUC-006, REQ-SUC-026, REQ-SUC-028]
requiere_humano: true
---

## Objetivo

Textos y envío con constancia de las comunicaciones del suceso con efecto ante una autoridad o un tercero: hecho relevante al Concedente y la CNRT, registro de la CNRT y ART por arrollamiento, e informe a la CNRT con copia al operador de pasajeros. Los relojes y registros ya existen (T1-27, T1-31, T1-32).

## Criterio de aceptación

- La comunicación del hecho relevante sale con hora y constancia (huella del texto enviado) y cumple su reloj.
- Una colisión con persona con conductor identificado genera las comunicaciones al registro de la CNRT y a la ART con hora y constancia.
- El informe de un suceso con tren de pasajeros sale a la CNRT con copia al operador y constancia de ambos envíos.
- Ningún texto enviado lleva datos personales reservados.
- Las rutas por suceso carga el suceso en el caso de uso y llama `exigir(usuario, accion, { tipo: "suceso", id, empresa, linea, ramal })` antes de leer o escribir y los listados filtran con `filtroDeAlcance`, como T1-22, con un test donde un usuario de otra empresa recibe 404.
- Pasa REQ-SUC-006 a `Estado: hecho` (es la última tarea del grafo que lo cubre; antes: T1-19, T1-27), con al menos un test que lo nombra en el título.
- Pasa REQ-SUC-026 a `Estado: hecho` (es la última tarea del grafo que lo cubre; antes: T1-18, T1-31), con al menos un test que lo nombra en el título.
- Pasa REQ-SUC-028 a `Estado: hecho` (es la última tarea del grafo que lo cubre; antes: T1-18, T1-32), con al menos un test que lo nombra en el título.

## Fuentes

- [plan/requisitos/SUC.md](../requisitos/SUC.md)
- Contrato 24.3.1; CCT LF art. 34 y CCT UF; convenios con SOFSE del anexo 4

## Notas

- Creada por T0-30 (planificación de la etapa 1). `requiere_humano: true`: es una hoja del grafo (ninguna tarea automática depende de ella) y va después de las tareas automáticas de su módulo.
- Ajustada por la revisión de la PR #40: autorización por recurso (`config.permiso` solo mira el rol; el alcance sobre el recurso lo aplica el caso de uso, `plataforma/identidad/src/plugin.ts`).
- Plan (T1-73): (1) dominio puro `modulos/sucesos/src/dominio/comunicaciones.ts` con los destinos por tipo (hecho relevante → Concedente y CNRT; arrollamiento → registro de la CNRT y ART; informe a pasajeros → CNRT y copia al operador), la redacción determinista del texto solo con datos no personales y la validación del envío; (2) migración `0016-comunicaciones-con-constancia.sql`: `destino` y `papel` en `comunicaciones_del_suceso`, una por suceso, tipo y destino, y lo enviado inmutable; (3) casos de uso `src/aplicacion/comunicaciones.ts` (qué corresponde con el texto y su huella, envío con la huella leída, listado y lectura) con `exigir` por suceso y `filtroDeAlcance` en el listado; (4) rutas `src/http/comunicaciones.ts` con `config.permiso` `sucesos.comunicacion`; (5) tests de dominio y de integración contra PostgreSQL con los requisitos en el título.
- Hecho: el envío guarda una fila por destino con el texto, su huella SHA-256 (constancia de lo enviado), canal escrito, destinatario, hora y la constancia de recepción si se tiene; 409 si ya salió o si la huella no es la del texto actual; 422 si no corresponde al suceso, falta un destino, la hora es anterior al suceso o futura, o el texto repite un dato reservado del suceso (Ley 25.326; SO-001 IV.3.1.4). El hecho relevante cumple su reloj de 24 h a la hora del envío (contrato 24.3.1) y después ya no se descarta. Publica `sucesos.comunicacion-enviada` (sin destinatarios ni texto) y audita cada fila. Otra empresa u otro ramal reciben 404 y no ven nada en el listado.
- Verificación: `pnpm verificar` en verde contra `crm_t1_73`. Sin pantallas (no hay e2e). La revisión se hizo en línea leyendo los roles `revisor-codigo` y `revisor-seguridad` (esta sesión no tiene herramienta de subagentes); el único hallazgo (el `enviada` de lo que corresponde contaba filas sin destino, anteriores a 0016) se corrigió.
- Para la persona que aprueba (`requiere_humano`): los textos de `redactarComunicacion` tienen efecto ante la CNRT, el Concedente, la ART y SOFSE y hay que validarlos con el asesor; el canal y la constancia de recepción los registra quien envía (el sistema no despacha el correo ni la nota).
