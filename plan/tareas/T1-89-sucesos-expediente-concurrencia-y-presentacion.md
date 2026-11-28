---
id: T1-89
titulo: Sucesos: expediente sin carreras ni deadlocks entre ediciones, firmas y presentación, y presentación solo del concesionario
etapa: 1
modulo: modulos/sucesos
estado: lista
depende: [T1-24]
requisitos: []
requiere_humano: false
---

## Objetivo

Cerrar lo que quedó de la revisión de la PR #86 (T1-24) en el expediente del suceso: ediciones, firmas y presentación simultáneas pueden pisarse o trabarse, un subcontratista puede presentar el expediente, y el operador no puede leer su propia firma.

## Criterio de aceptación

- `editarSuceso` y `registrarDocumento` toman sus bloqueos en el mismo orden (primero el suceso, después el expediente): dos pedidos simultáneos no terminan en un deadlock (40P01) ni en un 500 (test de integración con las dos operaciones en paralelo, repetido).
- `editarExpediente` y `presentarExpediente` leen el suceso con bloqueo (`for update`) dentro de la transacción: una reclasificación concurrente no deja presentar un expediente al que le falta un documento que la nueva clasificación exige (test REQ-SUC-008 con las dos operaciones en paralelo).
- `firmarDocumento` y `editarExpediente` no se pisan: una firma sobre una versión que una edición simultánea dejó de exigir o reemplazó responde 409 (test).
- **Separación de funciones:** presentar el expediente a Seguridad Operacional exige, en el caso de uso, el rol `concesionario` de la empresa del suceso; un subcontratista o un operador con el suceso en su alcance recibe 403 (test REQ-SUC-008).
- `leerFirma`: el usuario del operador que firmó como `operador` puede leer su propia firma (hoy recibe 404), sin ver nada más del suceso (test REQ-SUC-011).
- Toda escritura sigue pasando por `src/aplicacion/` en una transacción que audita y publica su evento; los cambios de esquema van en migraciones nuevas (una aplicada no se edita).
- Los tests de integración corren contra la base real, sin mocks de la base, y los que cubren un requisito lo nombran en el título.

## Fuentes

- [plan/requisitos/SUC.md](../requisitos/SUC.md) (REQ-SUC-008 y REQ-SUC-011, ya `hecho`: esta tarea no los reabre)
- Técnico 8.3.2 y 8.3.3; SO-PE-001 V.1.6 a V.1.11; SO-001 IV.4.5

## Notas

- Creada por la sesión de revisión el 2026-11-28 con lo que quedó pendiente al integrar la PR #86 (comentarios de revisión en la PR).
