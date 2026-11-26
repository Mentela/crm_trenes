---
id: T1-23
titulo: Sucesos: base del expediente con documentos, firmas, versiones y evidencias
etapa: 1
modulo: modulos/sucesos
estado: lista
depende: [T1-20, T1-21]
requisitos: [REQ-SUC-016]
requiere_humano: false
---

## Objetivo

Segunda migración del esquema `sucesos`: expediente, documentos con sus versiones, firmas, evidencias (referencia al objeto de `@crm/archivos` y su huella) y medidas, con las mismas reglas de conservación.

## Criterio de aceptación

- Un documento firmado no se modifica: corregirlo crea una versión nueva y la anterior queda (restricción en la base, con test).
- Cada tabla nueva guarda el id del suceso del que cuelga, para autorizar a través de él (T1-21).
- La base rechaza el DELETE en todas las tablas nuevas y cada registro lleva su fecha de conservación.
- Las evidencias guardan huella SHA-256, autor, hora de carga y hora de captura.
- Deja REQ-SUC-016 en `Estado: en-curso`, con sus tests nombrándolo: lo pasa a `hecho` T1-75.

## Fuentes

- [plan/requisitos/SUC.md](../requisitos/SUC.md)
- C:/Users/loren/Proyectos/demo_trenes/api/src/schema.sql
- `plataforma/archivos`

## Notas

- Creada por T0-30 (planificación de la etapa 1).
