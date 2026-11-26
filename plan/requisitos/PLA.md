# Requisitos de la plataforma común (PLA)

### REQ-PLA-001 · Errores con formato estándar

- Fuente: Estándar delta4c-dev:api (RFC 9457)
- Obligación: Toda respuesta de error de la API usa `application/problem+json` con tipo, título, estado y detalle, sin filtrar datos internos
- Plazo y multa: —
- Criterio de aceptación: Un error de dominio se convierte en problem+json con el código HTTP que declara; un error inesperado devuelve 500 genérico y queda en el log con su traceId
- Etapa: 0
- Estado: hecho

### REQ-PLA-002 · Base única y centralizada

- Fuente: Técnico 9.2.1 inc. 5
- Obligación: Base de datos unificada y centralizada para el sistema de gestión del tráfico y los demás módulos
- Plazo y multa: Operativo desde la TdP (técnico 9.1.3)
- Criterio de aceptación: Cada módulo migra su propio esquema en una única base PostgreSQL; el migrador registra cada migración aplicada y rechaza una migración aplicada que cambió
- Etapa: 0
- Estado: pendiente

### REQ-PLA-003 · Registros inalterables y trazables

- Fuente: Técnico 9.1.4 y 9.2.5; contrato 7.2.9.1; ARO art. 6 («registrada en forma inviolable»)
- Obligación: Registros electrónicos de autorizaciones, asignaciones e incidencias durante todo el plazo, auditables por la CNRT en integridad y trazabilidad
- Plazo y multa: Toda la concesión + 10 años (contrato 24.3.3)
- Criterio de aceptación: Cada cambio deja un registro con la huella del anterior; la base rechaza UPDATE y DELETE sobre la auditoría; la verificación recorre la cadena y detecta una alteración
- Etapa: 0
- Estado: pendiente

### REQ-PLA-004 · Eventos entre módulos y con sistemas externos

- Fuente: Técnico 9.2.1 inc. 4 (intercambio de datos entre operadores) y 9.3.1 (integraciones)
- Obligación: Intercambiar datos con operadores y sistemas externos con respaldo
- Plazo y multa: —
- Criterio de aceptación: Un evento se publica en la misma transacción que el cambio; si la transacción se revierte, el evento no existe; las entregas externas se firman con HMAC y se reintentan; los handlers son idempotentes
- Etapa: 0
- Estado: pendiente

### REQ-PLA-005 · Plazos en días hábiles y corridos

- Fuente: Contrato 7.4.3 (silencio = aprobación a 10-15 DH), anexo IV 7; Ley 27.399
- Obligación: Computar plazos en días hábiles administrativos, hábiles bancarios y corridos, con feriados nacionales
- Plazo y multa: Varía por obligación
- Criterio de aceptación: Un reloj calcula su vencimiento con el calendario que corresponde y avisa antes de vencer; los feriados trasladables se pueden cargar por año
- Etapa: 0
- Estado: pendiente

### REQ-PLA-006 · Acceso por empresa, línea y ramal

- Fuente: Contrato 7.2.10.2 (separación frente al operador vinculado); técnico 10.2 (acceso de la CNRT)
- Obligación: Controlar y registrar accesos; la CNRT accede a los sistemas de tráfico y mantenimiento
- Plazo y multa: —
- Criterio de aceptación: Un usuario solo ve recursos de su empresa, línea y ramal; la CNRT ve en solo lectura y cada consulta suya se audita; una ruta sin permiso declarado no se puede registrar
- Etapa: 0
- Estado: pendiente

### REQ-PLA-007 · Ubicación por ramal y kilómetro

- Fuente: Técnico 25.2.14.2 (POSGAR 07 / Gauss-Krüger)
- Obligación: Georreferenciar con el marco oficial
- Plazo y multa: —
- Criterio de aceptación: Toda ubicación se guarda por ramal y km; las coordenadas se derivan del eje calibrado y se pueden expresar en POSGAR 07
- Etapa: 0
- Estado: pendiente

### REQ-PLA-008 · Evidencias inalterables

- Fuente: Técnico 17.2.2 (órdenes de servicio inalterables); anexo IV 7 (descargo con prueba documental)
- Obligación: Conservar documentos y evidencias sin posibilidad de alteración
- Plazo y multa: —
- Criterio de aceptación: Un archivo subido queda con su huella SHA-256 y bloqueo de objeto; un intento de sobrescribirlo falla
- Etapa: 0
- Estado: pendiente

### REQ-PLA-009 · Informes reproducibles

- Fuente: Contrato 24 (información incompleta = no presentada); anexo IV
- Obligación: Emitir informes a la CNRT que se puedan reproducir ante un sumario
- Plazo y multa: 100 UP por día de demora
- Criterio de aceptación: Un informe se genera desde una plantilla versionada y datos con fecha de corte; regenerarlo con la misma versión y corte da el mismo PDF (misma huella)
- Etapa: 0
- Estado: pendiente

### REQ-PLA-010 · Disponibilidad y operación sin sistema

- Fuente: Técnico 9.2.2 y 9.2.3
- Obligación: Funcionamiento 24 h, respaldo, recuperación ante desastres y procedimientos documentados sin sistema
- Plazo y multa: Niveles «que se establezcan» (consulta pendiente)
- Criterio de aceptación: La API expone salud y disponibilidad; el apagado termina los requests en curso; el procedimiento de contingencia está documentado
- Etapa: 0
- Estado: pendiente

### REQ-PLA-011 · Entrega de datos al final de la concesión

- Fuente: Técnico 9.2.6
- Obligación: Entregar datos, configuraciones y bases al finalizar
- Plazo y multa: —
- Criterio de aceptación: Exportación completa en formato abierto con la cadena de auditoría verificable
- Etapa: 1
- Estado: pendiente
