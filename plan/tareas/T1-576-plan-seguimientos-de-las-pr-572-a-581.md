---
id: T1-576
titulo: Plan: seguimientos de las PR 572 a 581
etapa: 1
modulo: plan/tareas
estado: hecha
depende: []
requisitos: []
requiere_humano: true
---

## Objetivo

Anotar en la revisión final las PR integradas desde la #572, dar por cumplido lo que cierran y cargar las tareas que salieron de la revisión.

## Criterio de aceptación

- `plan/revision-final.md` tiene las filas de las PR #572, #575, #576, #577, #578 y #581, sin tocar las que ya estaban.
- `plan/handoff-cierre.md` y `plan/decisiones.md` dicen qué se cumplió, qué falta y qué se decidió.
- `node herramientas/tareas.mjs` no da errores.

## Notas

- **Tareas nuevas:** [T1-567](T1-567-sucesos-prioridad-alta-la-auditoria-no-lleva-en-claro-el-tren-el-origen-ni-el-clima.md) (sucesos), condición para cargar datos reales; [T1-568](T1-568-sucesos-el-expediente-nombra-los-partes-y-registros-enviados-y-su-nota-no-confunde-informado.md) (sucesos), condición del primer expediente real; [T1-573](T1-573-eventos-un-modulo-declara-externos-solo-sus-propios-eventos.md) (eventos), antes de T1-551; [T1-574](T1-574-sucesos-un-cambio-que-no-cambia-nada-no-deja-una-fila-y-las-horas-van-al-milisegundo.md) (sucesos) y [T1-575](T1-575-bienes-una-subida-que-falla-deja-la-causa-en-el-log.md) (bienes), sin fecha.
- **Tareas que cambian:** [T1-551](T1-551-sucesos-los-eventos-que-no-tiene-que-recibir-un-externo-son-internos.md) depende de T1-573. [T1-509](T1-509-exportacion-el-inventario-inicial-y-el-informe-conjunto-salen-sin-los-reservados.md) suma dos condiciones a sus tests y a su regla. [T1-558](T1-558-sucesos-prioridad-alta-el-log-no-lleva-lo-que-contesta-el-almacen.md) sigue el criterio de T1-557. [T2-26](T2-26-trafico-otras-redes-y-operadores.md) no audita entera la dirección de una suscripción.
- La #579 (T1-563) no estaba integrada al escribir esta: su fila va en el próximo plan. Las condiciones que suma a T1-509 ya están.
- La #580 (T1-427) quedó bloqueada y sin código: no lleva fila. La aceptación del ADR 0024 y sus tareas van en otra PR, que espera a Lorenzo: cambia el texto del ADR y suma un paquete nuevo, `plataforma/operacion`.
- **Reemplaza a la PR #583 (T1-569),** con el mismo contenido. El título de esa PR decía que se aceptaba el ADR 0024, y no se podía corregir: habría quedado en la historia de `desarrollo`. El número T1-569 no se usa.

## Para la revisión final

- **Tema:** 3. Datos personales y reservados
- **Prioridad:** media
- **Qué cambió:** se suman cinco tareas y cambian las condiciones para usar el sistema con datos reales. Antes de cargar datos reales se agregan T1-567, sobre la auditoría de los sucesos, y dos condiciones del almacén de archivos. Antes del primer expediente real se agrega T1-568. Antes de la primera suscripción externa se agrega T1-573. Se dan por cumplidas T1-496, T1-550, T1-557 y T1-562. Cambian las tareas T1-551, T1-509, T1-558 y T2-26. No cambia código.
- **Por qué es sensible:** dice qué falta antes de cargar datos de personas y antes de entregarle un expediente a una autoridad (Ley 25.326; contrato 24.3.1).
- **Qué mirar:** la lista de condiciones del handoff: ¿falta algo antes de cargar datos reales o antes del primer expediente? ¿Alguna se dio por cumplida sin estarlo?
- **Si está mal:** se cambia en otra PR de plan. Ningún dato cambia.
