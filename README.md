# ZynerWABA · instalación nativa

Bandeja multiempresa de WhatsApp Cloud API. Node.js se ejecuta con el usuario de sistema zynerwaba. MariaDB guarda la configuración y los mensajes. Apache sirve HTTPS. No se conecta ninguna línea durante la instalación.

## Requisitos
Linux con systemd, Node.js 22 o posterior en /usr/bin/node, npm, Git, Bash, curl, iproute, util-linux, OpenSSL, MariaDB activa con acceso local de root por socket. Para HTTPS se requiere Apache activo con SSL, headers, rewrite, proxy, proxy_http y proxy_wstunnel, y Certbot. Configure MariaDB para escuchar solo en localhost. Use un dominio propio apuntando a la IP del servidor y abra 80/443.

En Rocky Linux 10 instale los paquetes faltantes con dnf. En Debian o Ubuntu active los módulos de Apache con sudo a2enmod ssl headers rewrite proxy proxy_http proxy_wstunnel. Si SELinux restringe al proxy, permita únicamente el destino necesario sin desactivar SELinux.

## Primera instalación
Use una carpeta nueva y sustituya wa.ejemplo.com por el dominio real. Revise el código antes de ejecutar con privilegios.

```bash
sudo git clone https://github.com/miguelleonh0331/zynervoxwaba.git /opt/zynerwaba
cd /opt/zynerwaba
sudo ./install.sh wa.ejemplo.com
sudo ./deploy/https.sh
sudo grep '^INITIAL_ADMIN_PASSWORD=' /etc/zynerwaba/app.env
```

Si Apache usa direcciones explícitas, pase la IPv4 local como argumento de https.sh. Si ya tiene proxy y certificado propios, omita ese script y adapte deploy/apache.conf. No duplique nombres de host. El programa escucha solo en 127.0.0.1:37125 y requiere HTTPS para las cookies. Acceda en https://wa.ejemplo.com/panel/ como admin. Guarde la contraseña en un gestor. Cambiar el archivo de entorno no cambia cuentas existentes.

## Primera línea

1. Crea una empresa activa sin líneas y pulsa **Conectar Meta**. Introduce Phone Number ID, WABA ID, App Secret y Access Token de la misma aplicación. Usa una línea ya registrada y conectada en Meta. Se requieren permisos de mensajería y administración de WhatsApp.
2. Verifica el dominio que muestra la vista previa. El destino nuevo será https://wa.ejemplo.com/panel/webhook/meta. El panel verifica la relación de la línea con la WABA y, al confirmar, solicita a Meta la suscripción si hace falta y el webhook por número.
3. En una migración guarda el destino anterior, coordina el corte y mantén el servidor anterior disponible. Confirmar puede detener la recepción allí. No existe reversión automática. Si falla, revisa el estado antes de reintentar con los mismos datos. La activación no importa mensajes ni contactos.
4. Crea el administrador de empresa. Cierra sesión, entra con ese usuario y prueba mensajes entrantes y salientes con un teléfono de prueba. Verifica también archivos y estados de entrega.

## Operación

Compruebe el servicio con sudo systemctl status zynerwaba y sudo journalctl -u zynerwaba. Respalde por separado /etc/zynerwaba/app.env, /opt/zynerwaba/data y una exportación de la base zynerwaba. Sin CREDENTIALS_KEY no se pueden recuperar los secretos. No guarde respaldos en Git. El instalador no migra datos de otras versiones. Repetir install.sh conserva una instalación terminada. Si falló a mitad de camino revise la base y el usuario antes de reintentar.

## Pruebas

Ejecute node --test tests/meta.cjs. El flujo de integración prueba una instalación limpia, inicio de sesión con certificado de laboratorio y rechazo de un desafío incorrecto. No usa credenciales de Meta.

Es una distribución del piloto. Las rutas auxiliares de ventana de atención, notas internas, apertura y cronología devolvieron 404 en el piloto. Validar estos módulos antes de depender de ellos. El receptor acusa recibo antes de completar el procesamiento. No hay garantía de recuperación de eventos tras una caída. El alta automática está orientada a la primera línea de cada empresa.

## Autoatención IA

En Empresas, pulsa Autoatención IA junto a la empresa. Un administrador de empresa puede entrar desde IA en la bandeja. Los agentes no tienen acceso a esta configuración. La clave de DeepSeek se cifra con CREDENTIALS_KEY y nunca se devuelve al navegador. Si se pierde esa clave de cifrado habrá que volver a introducir las credenciales.

1. Selecciona Flash o Pro y pega la clave solo en el panel HTTPS. Configura instrucciones, datos comerciales y los campos a recopilar. El catálogo opcional de Viexperu es público y referencial. No representa inventario ni realiza reservas.
2. Elige las líneas y guarda. Guardar apaga el bot. Usa el simulador con información ficticia. La simulación hace una petición de pago a DeepSeek, sin mensajes a WhatsApp.
3. Activa expresamente la atención cuando tengas permiso para compartir los datos con el proveedor. Pueden enviarse el mensaje, hasta ocho textos previos desde la activación, los campos recopilados y el contexto. Define una política de retención para las sesiones. Configura límites de gasto en el proveedor.
4. El asistente solo atiende textos nuevos en líneas activas, conversaciones abiertas sin agente y dentro de la ventana de servicio. Las pausas se revisan en Atención humana. Reanudar conserva los datos y espera el siguiente mensaje. No hay reintento automático de envíos fallidos. Los trabajos pendientes en memoria se pierden al reiniciar.

## Inventario y atención comercial

La instalación nativa crea la estructura vacía del CRM. No importa clientes, salidas ni claves. La IA y el cierre de ventas crean las etapas internas que falten al registrar la primera solicitud o venta. En Acciones → Inventario configura destinos, horarios, puntos de recojo, paquetes y salidas con cupos. La web pública tiene su propio catálogo.

Desde la ficha se puede asignar una carpeta sin cambiar la gestión comercial. Cotizar no consume cupos. Reservar aparta cupos hasta el pago o el vencimiento. El plazo inicial de 1440 minutos se ajusta en Reservas para nuevas operaciones. El pago lo verifica el asesor. La cancelación libera cupos y no procesa reembolsos bancarios.

La papelera de la bandeja es exclusiva de administradores. Elimina la ficha y su conversación, incluidas notas, tareas, oportunidades e historial de IA. Mantiene reservas, importes y bajas de difusión. Primero hay que resolver los pagos pendientes.

## Actualización desde la primera versión nativa

Respalda la base, los archivos y la configuración. Desde el directorio de instalación, con el servicio detenido durante la migración, ejecuta

```sh
git pull --ff-only
sudo mariadb zynerwaba < db/ai.sql
sudo mariadb zynerwaba < db/inventario.sql
sudo systemctl restart zynerwaba
```

No se registra ningún webhook durante la instalación. Ejecuta las pruebas unitarias con `npm test`. Los scripts manuales de integración en `tests/integration` requieren una base de laboratorio con una línea de empresa 1 y MariaDB por socket.
