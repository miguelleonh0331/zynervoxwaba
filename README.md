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
