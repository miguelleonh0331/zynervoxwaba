# ZynerWABA

Bandeja multiempresa para WhatsApp Cloud API. Esta distribución instala Node.js 22, MariaDB 11.4 y Caddy con Docker Compose. La base inicial contiene 63 tablas sin datos comerciales. Cada instalación genera sus propias claves.

## Instalación en Linux

Usa un servidor con Docker Engine, Docker Compose v2 reciente con soporte para --wait-timeout, Bash, Git, curl y OpenSSL. El usuario debe poder ejecutar Docker. Elige un subdominio público, apunta su registro A al nuevo servidor y comprueba también el AAAA si existe. Deja libres y accesibles los puertos TCP 80 y 443. Si ya hay Apache o Nginx en esos puertos, adapta el proxy antes de iniciar. El instalador no desactiva servicios existentes.

Ejemplo para un VPS dedicado, sustituyendo el dominio por el real:

```bash
git clone https://github.com/miguelleonh0331/zynervoxwaba.git
cd zynervoxwaba
sudo ./install.sh wa.ejemplo.com
sudo grep '^INITIAL_ADMIN_PASSWORD=' .env
```

Abre https://wa.ejemplo.com/panel/ con el usuario **admin**. Consulta la contraseña solo en una terminal privada y guárdala en tu gestor de contraseñas. La clave inicial solo crea el primer administrador. Cambiarla en el archivo no cambia una cuenta existente. Protege el archivo .env, especialmente CREDENTIALS_KEY. Nunca lo publiques.

## Primera línea

1. Crea una empresa activa sin líneas y pulsa **Conectar Meta**. Introduce Phone Number ID, WABA ID, App Secret y Access Token de la misma aplicación. Usa una línea ya registrada y conectada en Meta. Se requieren permisos de mensajería y administración de WhatsApp.
2. Verifica el dominio que muestra la vista previa. El destino nuevo será https://wa.ejemplo.com/panel/webhook/meta. El panel verifica la relación de la línea con la WABA y, al confirmar, solicita a Meta la suscripción si hace falta y el webhook por número.
3. En una migración guarda el destino anterior, coordina el corte y mantén el servidor anterior disponible. Confirmar puede detener la recepción allí. No existe reversión automática. Si falla, revisa el estado antes de reintentar con los mismos datos. La activación no importa mensajes ni contactos.
4. Crea el administrador de empresa. Cierra sesión, entra con ese usuario y prueba mensajes entrantes y salientes con un teléfono de prueba. Verifica también archivos y estados de entrega.

## Operación

Desde la carpeta del proyecto usa sudo docker compose ps para el estado y sudo docker compose logs --tail 50 app para diagnóstico. No compartas registros sin revisar. El comando de instalación se puede repetir con el mismo dominio y el mismo .env. No realiza migraciones de esquema. El SQL inicial solo se importa en un volumen vacío.

Antes de actualizar, respalda por separado el archivo .env, los volúmenes de medios y TLS y una exportación de MariaDB. Guarda las copias fuera del repositorio y comprueba la restauración en un entorno independiente. No uses docker compose down -v sobre datos reales. Este despliegue usa un proyecto Compose por servidor.

## Pruebas y alcance

Ejecuta node --test tests/meta.cjs para seis pruebas simuladas. El flujo de GitHub Actions prueba instalación con TLS interno y base vacía, inicio de sesión, rechazo de un desafío incorrecto y segundo arranque. No utiliza una cuenta de Meta ni valida el DNS de tu dominio.

Es una distribución del piloto. Las rutas auxiliares de ventana de atención, notas internas, apertura y cronología devolvieron 404 en el piloto. Validar estos módulos antes de depender de ellos. El receptor acusa recibo antes de completar el procesamiento. No hay garantía de recuperación de eventos tras una caída. El alta automática está orientada a la primera línea de cada empresa.
