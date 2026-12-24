---
id: T1-74
titulo: Sucesos: informe conjunto final con el operador, fuerza mayor y denuncia a la aseguradora
etapa: 1
modulo: modulos/sucesos
estado: lista
depende: [T1-72]
requisitos: [REQ-SUC-012, REQ-SUC-030, REQ-SUC-031]
requiere_humano: true
---

## Objetivo

Presentaciones que fijan o hacen caducar derechos: el informe conjunto final con el operador ante la CNRT, la notificación y el informe de fuerza mayor armados con el expediente, y la denuncia a la aseguradora, cuyo reloj corre desde el primer parte enviado (T1-72).

## Criterio de aceptación

- Un suceso con operador no se cierra sin el informe conjunto firmado por las dos partes; su presentación a la CNRT queda con hora y constancia y se adjunta a la fila del registro semestral.
- Marcar posible fuerza mayor abre el reloj de 10 DH; enviada la notificación, abre el de 10 DH del informe, que se arma con documentos y evidencias del expediente y sale con constancia.
- Un accidente abre el reloj de 24 h desde el envío del primer parte que lo incluye, que se cumple con la notificación a la aseguradora con hora y constancia.
- Las rutas por suceso carga el suceso en el caso de uso y llama `exigir(usuario, accion, { tipo: "suceso", id, empresa, linea, ramal })` antes de leer o escribir y los listados filtran con `filtroDeAlcance`, como T1-22, con un test donde un usuario de otra empresa recibe 404.
- Pasa REQ-SUC-012 a `Estado: hecho` (es la última tarea del grafo que lo cubre; antes: T1-20), con al menos un test que lo nombra en el título.
- Pasa REQ-SUC-030 a `Estado: hecho` (es la última tarea del grafo que lo cubre; antes: T1-19), con al menos un test que lo nombra en el título.
- Pasa REQ-SUC-031 a `Estado: hecho` (es la última tarea del grafo que lo cubre; antes: T1-19), con al menos un test que lo nombra en el título.

- La presentación del informe conjunto se guarda en `comunicaciones_del_suceso`, con tipo `informe_conjunto`, destino `cnrt` y `enviada_en` igual o posterior a la última firma. Es lo que lee la investigación del suceso (T1-384): un test comprueba que pasa a `concluida`.
- El cierre no exige esa presentación (decisión del 2026-12-24, `plan/decisiones.md`).

## Fuentes

- [plan/requisitos/SUC.md](../requisitos/SUC.md)
- Técnico 8.3.6 y 8.4.1; contrato 26.2 y 26.3; anexo IV 6; SO-PE-001 V.6

## Notas

- Creada por T0-30 (planificación de la etapa 1). `requiere_humano: true`: es una hoja del grafo (ninguna tarea automática depende de ella) y va después de las tareas automáticas de su módulo.
- Ajustada por la revisión de la PR #40: autorización por recurso (`config.permiso` solo mira el rol; el alcance sobre el recurso lo aplica el caso de uso, `plataforma/identidad/src/plugin.ts`).
- **Va por delante** en sucesos, después de T1-72: hasta que esté, ninguna investigación con operador puede figurar concluida (revisión de la PR #425).
- Presentar una versión corregida es otra tarea: [T1-406](T1-406-sucesos-presentar-a-la-cnrt-una-version-corregida-del-informe-conjunto.md). El índice de hoy admite una sola comunicación por destino.
