SET NAMES utf8mb4 COLLATE utf8mb4_unicode_ci;
CREATE TABLE IF NOT EXISTS `inv_destinos` (
  `id` int(10) unsigned NOT NULL AUTO_INCREMENT,
  `empresa_id` bigint(20) unsigned NOT NULL,
  `nombre` varchar(120) NOT NULL,
  `zona` enum('Sierra','Costa','Selva') NOT NULL,
  `region` varchar(80) NOT NULL DEFAULT '',
  `descripcion` text DEFAULT NULL,
  `precio` decimal(10,2) NOT NULL DEFAULT 0.00,
  `duracion` varchar(60) NOT NULL DEFAULT '',
  `cupos` int(11) NOT NULL DEFAULT 0,
  `activo` tinyint(1) NOT NULL DEFAULT 1,
  `orden` int(11) NOT NULL DEFAULT 0,
  `creado` datetime NOT NULL DEFAULT current_timestamp(),
  PRIMARY KEY (`id`),
  KEY `idx_zona_activo` (`zona`,`activo`),
  KEY `idx_orden` (`orden`,`id`),
  KEY `idx_emp` (`empresa_id`,`activo`,`orden`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
CREATE TABLE IF NOT EXISTS `inv_paquetes` (
  `id` int(10) unsigned NOT NULL AUTO_INCREMENT,
  `empresa_id` bigint(20) unsigned NOT NULL,
  `destino_id` int(10) unsigned NOT NULL,
  `nombre` varchar(160) NOT NULL,
  `precio` decimal(10,2) NOT NULL DEFAULT 0.00,
  `costo` decimal(10,2) NOT NULL DEFAULT 0.00,
  `notas` text DEFAULT NULL,
  `activo` tinyint(1) NOT NULL DEFAULT 1,
  `orden` int(11) NOT NULL DEFAULT 0,
  `creado` datetime NOT NULL DEFAULT current_timestamp(),
  `interno` tinyint(4) NOT NULL DEFAULT 0,
  PRIMARY KEY (`id`),
  KEY `idx_emp` (`empresa_id`,`activo`,`orden`),
  KEY `idx_destino` (`destino_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
CREATE TABLE IF NOT EXISTS `inv_horarios` (
  `id` int(10) unsigned NOT NULL AUTO_INCREMENT,
  `empresa_id` bigint(20) unsigned NOT NULL,
  `etiqueta` varchar(120) NOT NULL,
  `hora_salida` time DEFAULT NULL,
  `activo` tinyint(1) NOT NULL DEFAULT 1,
  `orden` int(11) NOT NULL DEFAULT 0,
  `creado` datetime NOT NULL DEFAULT current_timestamp(),
  PRIMARY KEY (`id`),
  KEY `idx_activo` (`activo`,`orden`),
  KEY `idx_emp` (`empresa_id`,`activo`,`orden`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
CREATE TABLE IF NOT EXISTS `inv_puntos_recojo` (
  `id` int(10) unsigned NOT NULL AUTO_INCREMENT,
  `empresa_id` bigint(20) unsigned NOT NULL,
  `nombre` varchar(120) NOT NULL,
  `referencia` varchar(200) NOT NULL DEFAULT '',
  `distrito` varchar(80) NOT NULL DEFAULT '',
  `activo` tinyint(1) NOT NULL DEFAULT 1,
  `orden` int(11) NOT NULL DEFAULT 0,
  `creado` datetime NOT NULL DEFAULT current_timestamp(),
  PRIMARY KEY (`id`),
  KEY `idx_activo` (`activo`,`orden`),
  KEY `idx_emp` (`empresa_id`,`activo`,`orden`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
CREATE TABLE IF NOT EXISTS `inv_paquete_horarios` (
  `paquete_id` int(10) unsigned NOT NULL,
  `horario_id` int(10) unsigned NOT NULL,
  PRIMARY KEY (`paquete_id`,`horario_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
CREATE TABLE IF NOT EXISTS `inv_paquete_puntos` (
  `paquete_id` int(10) unsigned NOT NULL,
  `punto_id` int(10) unsigned NOT NULL,
  PRIMARY KEY (`paquete_id`,`punto_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
CREATE TABLE IF NOT EXISTS `inv_vehiculos` (
  `id` int(10) unsigned NOT NULL AUTO_INCREMENT,
  `empresa_id` bigint(20) unsigned NOT NULL,
  `placa` varchar(20) NOT NULL,
  `tipo` varchar(30) NOT NULL DEFAULT 'Bus',
  `marca_modelo` varchar(120) NOT NULL DEFAULT '',
  `capacidad` int(11) NOT NULL DEFAULT 0,
  `proveedor` varchar(160) NOT NULL DEFAULT '',
  `contacto` varchar(60) NOT NULL DEFAULT '',
  `notas` text DEFAULT NULL,
  `activo` tinyint(1) NOT NULL DEFAULT 1,
  `creado` datetime NOT NULL DEFAULT current_timestamp(),
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_empresa_placa` (`empresa_id`,`placa`),
  KEY `idx_emp` (`empresa_id`,`activo`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
CREATE TABLE IF NOT EXISTS `inv_personal` (
  `id` int(10) unsigned NOT NULL AUTO_INCREMENT,
  `empresa_id` bigint(20) unsigned NOT NULL,
  `nombre` varchar(160) NOT NULL,
  `rol` varchar(20) NOT NULL DEFAULT 'guia',
  `dni` varchar(20) NOT NULL DEFAULT '',
  `telefono` varchar(30) NOT NULL DEFAULT '',
  `licencia` varchar(40) NOT NULL DEFAULT '',
  `notas` text DEFAULT NULL,
  `activo` tinyint(1) NOT NULL DEFAULT 1,
  `creado` datetime NOT NULL DEFAULT current_timestamp(),
  PRIMARY KEY (`id`),
  KEY `idx_emp_rol` (`empresa_id`,`rol`,`activo`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
CREATE TABLE IF NOT EXISTS `inv_salidas` (
  `id` int(10) unsigned NOT NULL AUTO_INCREMENT,
  `empresa_id` bigint(20) unsigned NOT NULL,
  `paquete_id` int(10) unsigned NOT NULL,
  `fecha` date NOT NULL,
  `horario_id` int(10) unsigned DEFAULT NULL,
  `vehiculo_id` int(10) unsigned DEFAULT NULL,
  `conductor_id` int(10) unsigned DEFAULT NULL,
  `guia_id` int(10) unsigned DEFAULT NULL,
  `cupos_total` int(11) NOT NULL DEFAULT 0,
  `cupos_tomados` int(11) NOT NULL DEFAULT 0,
  `activo` tinyint(1) NOT NULL DEFAULT 1,
  `creado` datetime NOT NULL DEFAULT current_timestamp(),
  `carga_crm` int(11) DEFAULT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_salida` (`paquete_id`,`fecha`,`horario_id`),
  UNIQUE KEY `carga_crm` (`carga_crm`),
  KEY `idx_emp_fecha` (`empresa_id`,`fecha`,`activo`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
CREATE TABLE IF NOT EXISTS `inv_reservas` (
  `id` int(10) unsigned NOT NULL AUTO_INCREMENT,
  `empresa_id` bigint(20) unsigned NOT NULL,
  `salida_id` int(10) unsigned NOT NULL,
  `punto_id` int(10) unsigned DEFAULT NULL,
  `nombre` varchar(160) NOT NULL DEFAULT '',
  `telefono` varchar(30) NOT NULL DEFAULT '',
  `pasajeros` int(11) NOT NULL DEFAULT 1,
  `estado` enum('pendiente','confirmada','cancelada') NOT NULL DEFAULT 'pendiente',
  `origen` varchar(40) NOT NULL DEFAULT 'chat_web',
  `notas` text DEFAULT NULL,
  `creado` datetime NOT NULL DEFAULT current_timestamp(),
  `importe_final` decimal(12,2) DEFAULT NULL,
  `costo_total` decimal(12,2) DEFAULT NULL,
  `contact_id` bigint(20) unsigned DEFAULT NULL,
  `message_id` bigint(20) unsigned DEFAULT NULL,
  `es_prueba` tinyint(4) NOT NULL DEFAULT 0,
  `carga_crm` int(11) DEFAULT NULL,
  `vence_utc` datetime DEFAULT NULL,
  `vencida` tinyint(4) NOT NULL DEFAULT 0,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_chat_sale` (`empresa_id`,`contact_id`,`message_id`),
  UNIQUE KEY `carga_crm` (`carga_crm`),
  KEY `idx_emp` (`empresa_id`,`estado`,`creado`),
  KEY `idx_salida` (`salida_id`),
  KEY `ix_vencimiento` (`estado`,`vence_utc`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
CREATE TABLE IF NOT EXISTS `inv_historial` (
  `id` int(11) NOT NULL,
  `empresa_id` int(11) DEFAULT NULL,
  `etapa` int(11) DEFAULT NULL,
  `etapa_nombre` varchar(100) DEFAULT NULL,
  `nombre` varchar(100) DEFAULT NULL,
  `telefono` varchar(30) DEFAULT NULL,
  `zona` varchar(100) DEFAULT NULL,
  `destino` varchar(255) DEFAULT NULL,
  `paquete` varchar(255) DEFAULT NULL,
  `fecha_viaje` varchar(30) DEFAULT NULL,
  `horario` varchar(100) DEFAULT NULL,
  `pasajeros` int(11) DEFAULT NULL,
  `punto` varchar(255) DEFAULT NULL,
  `departamento` varchar(60) DEFAULT NULL,
  `referido` varchar(60) DEFAULT NULL,
  `completado` int(11) DEFAULT NULL,
  `reserva_id` int(11) DEFAULT NULL,
  `creado` datetime DEFAULT NULL,
  `actualizado` datetime DEFAULT NULL,
  `resultado` varchar(30) DEFAULT NULL,
  `prueba` int(11) DEFAULT NULL,
  `baja` int(11) DEFAULT NULL,
  `nombre_dado` int(11) DEFAULT NULL,
  `completos` int(11) DEFAULT NULL,
  PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
CREATE TABLE IF NOT EXISTS `inv_plazos` (
  `empresa_id` bigint(20) unsigned NOT NULL,
  `minutos` int(11) NOT NULL DEFAULT 1440,
  PRIMARY KEY (`empresa_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
ALTER TABLE inv_reservas
 ADD COLUMN IF NOT EXISTS importe_final DECIMAL(12,2),
 ADD COLUMN IF NOT EXISTS costo_total DECIMAL(12,2),
 ADD COLUMN IF NOT EXISTS contact_id BIGINT UNSIGNED,
 ADD COLUMN IF NOT EXISTS message_id BIGINT UNSIGNED,
 ADD COLUMN IF NOT EXISTS es_prueba TINYINT NOT NULL DEFAULT 0,
 ADD UNIQUE INDEX IF NOT EXISTS uq_chat_sale(empresa_id,contact_id,message_id);
ALTER TABLE inv_paquetes ADD COLUMN IF NOT EXISTS interno tinyint NOT NULL DEFAULT 0;
ALTER TABLE inv_salidas ADD COLUMN IF NOT EXISTS carga_crm INT UNIQUE;
ALTER TABLE inv_reservas ADD COLUMN IF NOT EXISTS carga_crm INT UNIQUE;
ALTER TABLE inv_reservas ADD COLUMN IF NOT EXISTS vence_utc DATETIME NULL,
 ADD COLUMN IF NOT EXISTS vencida TINYINT NOT NULL DEFAULT 0,
 ADD INDEX IF NOT EXISTS ix_vencimiento(estado,vence_utc);
CREATE OR REPLACE SQL SECURITY INVOKER VIEW zyner_inv_chat AS
SELECT x.*,
 CASE WHEN completado THEN 12 WHEN completos THEN 11 WHEN punto<>'' THEN 10 WHEN pasajeros<>'' THEN 9
 WHEN fecha_viaje<>'' THEN 7 WHEN paquete<>'' THEN 6 WHEN destino<>'' THEN 5 WHEN zona<>'' THEN 4 WHEN telefono<>'' THEN 3 WHEN nombre_dado THEN 2 ELSE 1 END etapa,
 CASE WHEN completado THEN 'Confirmó la reserva' WHEN completos THEN 'Completó sus datos' WHEN punto<>'' THEN 'Recojo' WHEN pasajeros<>'' THEN 'Pasajeros'
 WHEN fecha_viaje<>'' THEN 'Fecha' WHEN paquete<>'' THEN 'Paquete' WHEN destino<>'' THEN 'Destino' WHEN zona<>'' THEN 'Zona' WHEN telefono<>'' THEN 'Teléfono' WHEN nombre_dado THEN 'Nombre' ELSE 'Abrió el chat' END etapa_nombre,
 CASE WHEN gestion='lost' THEN 'sin_interes' WHEN gestion='quote' THEN 'cotizada' WHEN vencida OR gestion='expired' THEN 'vencida'
 WHEN estado_reserva='pendiente' THEN 'pendiente'
 WHEN gestion='cancel_sale' THEN 'cancelada'
 WHEN estado_reserva='cancelada' THEN 'cancelada'
 WHEN simulada OR reserva_demo THEN 'simulada'
 WHEN completado AND vinculada THEN 'vendida'
 WHEN completado THEN 'reservada'
 WHEN estado_reserva='cancelada' OR baja OR motivo LIKE 'Solicitó%' THEN 'cancelada'
 WHEN cierre THEN 'vendida'

 WHEN derivado THEN 'derivada'
 WHEN estado_reserva='pendiente' THEN 'pendiente'
 WHEN cerrado THEN 'cerrada'
 WHEN salida AND TIMESTAMPDIFF(HOUR,actualizado,UTC_TIMESTAMP()-INTERVAL 5 HOUR)>=24 THEN 'abandono'
 WHEN espera THEN 'esperando'
 WHEN cotizada THEN 'cotizada'
 ELSE 'activa' END resultado
FROM (
 SELECT y.*,(nombre_dado AND telefono<>'' AND destino<>'' AND paquete<>'' AND fecha_viaje<>'' AND CAST(pasajeros AS UNSIGNED)>0 AND punto<>'') completos
 FROM (

 SELECT c.id,l.empresa_id,c.phone COLLATE utf8mb4_unicode_ci telefono,COALESCE(r.nombre,JSON_VALUE(s.details,'$.Nombre'),c.name,'') COLLATE utf8mb4_unicode_ci nombre,
 COALESCE(rd.nombre,JSON_VALUE(s.details,'$.Destino'),'') COLLATE utf8mb4_unicode_ci destino,COALESCE(rp.nombre,JSON_VALUE(s.details,'$.Paquete'),'') COLLATE utf8mb4_unicode_ci paquete,
 COALESCE(DATE_FORMAT(rs.fecha,'%Y-%m-%d'),JSON_VALUE(s.details,'$."Fecha de viaje"'),'') COLLATE utf8mb4_unicode_ci fecha_viaje,COALESCE(CAST(r.pasajeros AS CHAR),JSON_VALUE(s.details,'$.Pasajeros'),'') COLLATE utf8mb4_unicode_ci pasajeros,
 COALESCE(rt.nombre,JSON_VALUE(s.details,'$."Punto de recojo"'),'') COLLATE utf8mb4_unicode_ci punto,COALESCE(rd.zona,d.zona,'') zona,
 '' departamento,COALESCE(rh.etiqueta,'') horario,'WhatsApp' referido,
 COALESCE(first_in.created_at-INTERVAL 5 HOUR,TIMESTAMPADD(SECOND,-TIMESTAMPDIFF(SECOND,UTC_TIMESTAMP(),NOW()),c.created_at)-INTERVAL 5 HOUR) creado,
 IF(m.direction='in',m.created_at,TIMESTAMPADD(SECOND,-TIMESTAMPDIFF(SECOND,UTC_TIMESTAMP(),NOW()),m.created_at))-INTERVAL 5 HOUR actualizado,
 COALESCE(TRIM(JSON_VALUE(s.details,'$.Nombre')),'')<>'' nombre_dado,
 IF(r.estado='confirmada',r.id,NULL) reserva_id,r.es_prueba reserva_demo,r.contact_id IS NOT NULL vinculada,IF(r.estado='confirmada' AND r.es_prueba=0,1,0) completado,r.estado estado_reserva,r.vencida vencida,ev.to_value gestion,
 (m.direction='out' AND m.status<>'failed') salida,
 (m.direction='out' AND m.status<>'failed' AND (m.body LIKE '%Envío tu solicitud%' OR m.body LIKE '%enviar esta solicitud%')) espera,
 (m.direction='out' AND m.status<>'failed' AND (m.body LIKE '%total referencial%' OR m.body LIKE '%S/%')) cotizada,
 ((m.direction='out' AND m.body LIKE 'Simulación completada%') OR EXISTS(SELECT 1 FROM conversation_events e WHERE e.contact_id=c.id AND e.empresa_id=l.empresa_id AND e.event_type='sale' AND e.to_value='simulada' AND CAST(e.from_value AS UNSIGNED)=m.id)) simulada,
 (c.id=COALESCE(JSON_VALUE(a.system_prompt,'$.demoContact'),0)) prueba,
 (c.status='closed') cerrado,COALESCE(s.reason,'') motivo,
 (COALESCE(s.paused,0)=1 OR c.owner_user_id IS NOT NULL) derivado,
 EXISTS(SELECT 1 FROM broadcast_optouts bo WHERE bo.empresa_id=l.empresa_id AND bo.phone=c.phone) baja,
 EXISTS(SELECT 1 FROM zyner_ai_cases ca WHERE ca.empresa_id=l.empresa_id AND ca.contact_id=c.id AND ca.kind='Venta cerrada' AND ca.message_id>=first_in.id AND ca.created_at>=c.last_message_at) cierre
 FROM contacts c JOIN `lines` l ON l.id=c.line_id
 JOIN messages first_in ON first_in.id=(SELECT MIN(mi.id) FROM messages mi WHERE mi.contact_id=c.id AND mi.direction='in')
 JOIN messages m ON m.id=(SELECT MAX(mm.id) FROM messages mm WHERE mm.contact_id=c.id)
 LEFT JOIN conversation_events ev ON ev.id=(SELECT MAX(ee.id) FROM conversation_events ee WHERE ee.contact_id=c.id AND ee.empresa_id=l.empresa_id AND ee.event_type IN ('workflow','sale') AND CAST(ee.from_value AS UNSIGNED)=m.id)
 LEFT JOIN zyner_ai_sessions s ON s.contact_id=c.id AND s.empresa_id=l.empresa_id
 LEFT JOIN ai_settings a ON a.empresa_id=l.empresa_id
 LEFT JOIN inv_destinos d ON d.id=(SELECT MIN(dd.id) FROM inv_destinos dd WHERE dd.empresa_id=l.empresa_id AND dd.nombre=JSON_VALUE(s.details,'$.Destino') COLLATE utf8mb4_unicode_ci)
 LEFT JOIN inv_reservas r ON r.id=(SELECT MAX(rr.id) FROM inv_reservas rr WHERE rr.empresa_id=l.empresa_id AND ((rr.contact_id=c.id AND (rr.message_id=m.id OR rr.estado='pendiente')) OR (rr.contact_id IS NULL AND rr.telefono=c.phone COLLATE utf8mb4_unicode_ci AND rr.creado>=TIMESTAMPADD(SECOND,TIMESTAMPDIFF(SECOND,UTC_TIMESTAMP(),NOW()),first_in.created_at) AND rr.creado>=c.last_message_at)))
 LEFT JOIN inv_salidas rs ON rs.id=r.salida_id
 LEFT JOIN inv_paquetes rp ON rp.id=rs.paquete_id
 LEFT JOIN inv_destinos rd ON rd.id=rp.destino_id
 LEFT JOIN inv_horarios rh ON rh.id=rs.horario_id
 LEFT JOIN inv_puntos_recojo rt ON rt.id=r.punto_id
 WHERE c.phone<>COALESCE(JSON_VALUE(a.system_prompt,'$.notify'),'')
) y
) x;
CREATE TABLE IF NOT EXISTS commercial_inboxes(
 id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,empresa_id BIGINT UNSIGNED NOT NULL,
 code VARCHAR(32) NOT NULL,name VARCHAR(40) NOT NULL,UNIQUE KEY company_code(empresa_id,code)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
CREATE OR REPLACE SQL SECURITY INVOKER VIEW commercial_current AS
SELECT c.id contact_id,l.empresa_id,
 CONVERT(CASE
 WHEN EXISTS(SELECT 1 FROM inv_reservas r WHERE r.empresa_id=l.empresa_id AND r.contact_id=c.id AND r.estado='pendiente') THEN 'hold'
 WHEN e.event_type='sale' THEN 'sale'
 WHEN e.to_value='expired' THEN 'no_reply'
 WHEN e.to_value LIKE 'box_%' AND b.id IS NULL THEN 'new'
 ELSE COALESCE(e.to_value,'new') END USING utf8mb4) COLLATE utf8mb4_unicode_ci inbox
FROM contacts c JOIN `lines` l ON l.id=c.line_id
LEFT JOIN conversation_events e ON e.id=(SELECT MAX(x.id) FROM conversation_events x
 WHERE x.contact_id=c.id AND x.empresa_id=l.empresa_id AND (x.event_type IN ('sale','inbox') OR
 (x.event_type='workflow' AND x.to_value IN ('cancel_sale','expired','quote','lost'))))
LEFT JOIN commercial_inboxes b ON b.empresa_id=l.empresa_id AND b.code=e.to_value COLLATE utf8mb4_unicode_ci;

CREATE OR REPLACE SQL SECURITY INVOKER VIEW inv_conversaciones AS SELECT a.id AS id,
a.empresa_id AS empresa_id,
a.etapa AS etapa,
CONVERT(a.etapa_nombre USING utf8mb4) COLLATE utf8mb4_unicode_ci AS etapa_nombre,
CONVERT(a.nombre USING utf8mb4) COLLATE utf8mb4_unicode_ci AS nombre,
CONVERT(a.telefono USING utf8mb4) COLLATE utf8mb4_unicode_ci AS telefono,
CONVERT(a.zona USING utf8mb4) COLLATE utf8mb4_unicode_ci AS zona,
CONVERT(a.destino USING utf8mb4) COLLATE utf8mb4_unicode_ci AS destino,
CONVERT(a.paquete USING utf8mb4) COLLATE utf8mb4_unicode_ci AS paquete,
CONVERT(a.fecha_viaje USING utf8mb4) COLLATE utf8mb4_unicode_ci AS fecha_viaje,
CONVERT(a.horario USING utf8mb4) COLLATE utf8mb4_unicode_ci AS horario,
CONVERT(a.pasajeros USING utf8mb4) COLLATE utf8mb4_unicode_ci AS pasajeros,
CONVERT(a.punto USING utf8mb4) COLLATE utf8mb4_unicode_ci AS punto,
CONVERT(a.departamento USING utf8mb4) COLLATE utf8mb4_unicode_ci AS departamento,
CONVERT(a.referido USING utf8mb4) COLLATE utf8mb4_unicode_ci AS referido,
a.completado AS completado,
a.reserva_id AS reserva_id,
a.creado AS creado,
a.actualizado AS actualizado,
CONVERT(a.resultado USING utf8mb4) COLLATE utf8mb4_unicode_ci AS resultado,
a.prueba AS prueba,
a.baja AS baja,
a.nombre_dado AS nombre_dado,
a.completos AS completos,cc.inbox FROM zyner_inv_chat a JOIN commercial_current cc ON cc.contact_id=a.id AND cc.empresa_id=a.empresa_id UNION ALL SELECT 1000000000+h.id AS id,
h.empresa_id AS empresa_id,
IF(r.estado='confirmada',12,LEAST(h.etapa,11)) AS etapa,
CONVERT(IF(r.estado='confirmada','Confirmó la reserva',IF(h.etapa>=11,'Completó sus datos',h.etapa_nombre)) USING utf8mb4) COLLATE utf8mb4_unicode_ci AS etapa_nombre,
CONVERT(h.nombre USING utf8mb4) COLLATE utf8mb4_unicode_ci AS nombre,
CONVERT(h.telefono USING utf8mb4) COLLATE utf8mb4_unicode_ci AS telefono,
CONVERT(h.zona USING utf8mb4) COLLATE utf8mb4_unicode_ci AS zona,
CONVERT(h.destino USING utf8mb4) COLLATE utf8mb4_unicode_ci AS destino,
CONVERT(h.paquete USING utf8mb4) COLLATE utf8mb4_unicode_ci AS paquete,
CONVERT(h.fecha_viaje USING utf8mb4) COLLATE utf8mb4_unicode_ci AS fecha_viaje,
CONVERT(h.horario USING utf8mb4) COLLATE utf8mb4_unicode_ci AS horario,
CONVERT(h.pasajeros USING utf8mb4) COLLATE utf8mb4_unicode_ci AS pasajeros,
CONVERT(h.punto USING utf8mb4) COLLATE utf8mb4_unicode_ci AS punto,
CONVERT(h.departamento USING utf8mb4) COLLATE utf8mb4_unicode_ci AS departamento,
CONVERT(h.referido USING utf8mb4) COLLATE utf8mb4_unicode_ci AS referido,
IF(r.estado='confirmada',1,0) AS completado,
h.reserva_id AS reserva_id,
h.creado AS creado,
h.actualizado AS actualizado,
CONVERT(CASE WHEN r.estado='cancelada' THEN 'cancelada' WHEN r.estado='pendiente' THEN 'pendiente' WHEN r.estado='confirmada' THEN IF(h.resultado='vendida','vendida','reservada') ELSE h.resultado END USING utf8mb4) COLLATE utf8mb4_unicode_ci AS resultado,
h.prueba AS prueba,
h.baja AS baja,
h.nombre_dado AS nombre_dado,
h.completos AS completos,CONVERT(CASE WHEN r.estado='confirmada' THEN 'sale' WHEN r.estado='cancelada' THEN 'cancel_sale' WHEN r.estado='pendiente' THEN 'hold' WHEN h.resultado='cotizada' THEN 'quote' WHEN h.resultado='abandono' THEN 'no_reply' WHEN h.etapa>3 THEN 'interested' ELSE 'new' END USING utf8mb4) COLLATE utf8mb4_unicode_ci AS inbox FROM inv_historial h LEFT JOIN inv_reservas r ON r.id=h.reserva_id AND r.empresa_id=h.empresa_id;
