---
id: T1-08
titulo: Red ferroviaria: superestructura de los activos lineales y zonas de vía
etapa: 1
modulo: modulos/red-ferroviaria
estado: lista
depende: [T1-07]
requisitos: [REQ-RED-011, REQ-RED-021]
requiere_humano: false
---

## Objetivo

Importar los activos lineales de cada línea como capa de superestructura (línea de base) y registrar las zonas de vía que exige el registro de inspecciones, con la división de cada línea como zona por defecto.

## Criterio de aceptación

- La importación conserva todos los campos de los activos lineales; «No Informa» o celda vacía queda «sin dato» con el texto original, y sale el listado por línea de segmentos operativos con superestructura sin dato.
- Cada km de la red operativa pertenece a exactamente una zona vigente; cambiar los límites deja la versión anterior con su fecha; un km operativo sin zona impide cerrar la carga y sale listado.
- El puerto `ConsultasDeRed` crece con la zona.
- Pasa REQ-RED-011 a `Estado: hecho`, con al menos un test que lo nombra en el título.
- Pasa REQ-RED-021 a `Estado: hecho`, con al menos un test que lo nombra en el título.

## Fuentes

- [plan/requisitos/RED.md](../requisitos/RED.md)
- PBCP Belgrano anexo 1, p. 24; San Martín anexo 1, p. 26; Urquiza anexo 1, p. 24–25
- Anexo IV 5.3.1 («Registro por zona»)

## Notas

- Creada por T0-30 (planificación de la etapa 1).
