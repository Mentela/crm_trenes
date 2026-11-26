---
id: T1-27
titulo: Sucesos: avisos derivados a los contactos de la jurisdicción, reloj del hecho relevante y difusión validada
etapa: 1
modulo: modulos/sucesos
estado: lista
depende: [T1-22]
requisitos: [REQ-SUC-003, REQ-SUC-006, REQ-SUC-023, REQ-SUC-025]
requiere_humano: false
---

## Objetivo

Registrar los avisos que deriva cada suceso, a los contactos de emergencia de su jurisdicción (por `ConsultasDeRed`), con su constancia; abrir y descartar el reloj del hecho relevante; y exigir la validación de Seguridad Operacional antes de una comunicación externa que no sea a una autoridad. El texto y el envío de la comunicación del hecho relevante con efecto ante el Concedente y la CNRT son T1-73.

## Criterio de aceptación

- Cada aviso queda con destinatario, hora, canal y constancia (huella del texto); el suceso publica el evento que usa el boletín de novedades de BOL (etapa 2).
- Dado un ramal y un km, se obtienen los contactos de emergencias de esa jurisdicción, los del centro de control y la guardia legal, y los recursos de auxilio con base y estado; uno fuera de servicio no se ofrece como disponible.
- Un suceso con motivo de hecho relevante abre el reloj de 24 h; descartarlo exige fundamento, que queda en la auditoría.
- Ningún evento ni envío a terceros lleva datos personales reservados (test sobre el contenido publicado).
- Rutas de avisos, contactos y recursos con `config.permiso`; la tarea programada que avisa a las 18 h se exporta en `src/worker.ts`.
- Toda ruta que cuelga de un suceso (por su id o por el id de un aviso) carga el suceso en el caso de uso y llama `exigir(usuario, accion, { tipo: "suceso", id, empresa, linea, ramal })` antes de leer o escribir; los listados filtran en SQL con `filtroDeAlcance`. Test de integración: un usuario de otra empresa y uno de otro ramal reciben 404 al leer o registrar un aviso de ese suceso o descartar su hecho relevante, y no ven nada de ese suceso en los listados. Los contactos y recursos de auxilio se filtran por la línea y el ramal del alcance.
- Pasa REQ-SUC-003 a `Estado: hecho` (es la última tarea del grafo que lo cubre; antes: T1-18), con al menos un test que lo nombra en el título.
- Deja REQ-SUC-006 en `Estado: en-curso`, con sus tests nombrándolo: lo pasa a `hecho` T1-73.
- Pasa REQ-SUC-023 a `Estado: hecho`, con al menos un test que lo nombra en el título.
- Pasa REQ-SUC-025 a `Estado: hecho`, con al menos un test que lo nombra en el título.

## Fuentes

- [ADR 0009](../../docs/adr/0009-modulo-red-y-consultas-entre-modulos.md) §2
- [plan/requisitos/SUC.md](../requisitos/SUC.md)
- C:/Users/loren/Proyectos/demo_trenes/api/src/servicios/sucesos.ts
- C:/Users/loren/Proyectos/demo_trenes/api/src/servicios/alertas.ts
- Contrato 7.6.1 y 24.3.1; técnico 8.1.7; SO-001 IV.3.1.3, IV.3.1.4 y IV.3.3

## Notas

- Creada por T0-30 (planificación de la etapa 1).
- Ajustada por la revisión de la PR #40: autorización por recurso (`config.permiso` solo mira el rol; el alcance sobre el recurso lo aplica el caso de uso, `plataforma/identidad/src/plugin.ts`).
