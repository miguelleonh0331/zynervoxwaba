#!/usr/bin/env bash
set -Eeuo pipefail
umask 077
cd "$(dirname "$0")"
die(){ echo "$*" >&2; exit 1; }
[[ $EUID == 0 && $PWD == /opt/zynerwaba ]] || die 'Ejecute sudo ./install.sh desde /opt/zynerwaba'
domain=${1:-}
[[ "$domain" =~ ^([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$ ]] || die 'Indique un dominio sin protocolo ni ruta'
for tool in npm mariadb openssl systemctl curl runuser; do command -v "$tool" >/dev/null || die "Falta $tool"; done
/usr/bin/node -e 'if (+process.versions.node.split(".")[0]<22) process.exit(1)' || die 'Se requiere Node 22+ en /usr/bin/node'
envfile=/etc/zynerwaba/app.env
unit=/etc/systemd/system/zynerwaba.service
if [[ -f $envfile ]]; then
  grep -Fxq "ZYNER_PUBLIC_ORIGIN=https://$domain" "$envfile" || die 'Revise el dominio existente'
  [[ -f $unit ]] || die 'Instalación parcial. Revise el servicio y la base antes de continuar.'
  systemctl start zynerwaba
else
  [[ ! -e $unit && ! -e data && ! -e node_modules ]] || die 'La instalación requiere una copia limpia'
  ! getent passwd zynerwaba >/dev/null || die 'Usuario del sistema ya existente'
  ! ss -H -ltn 'sport = :37125' | grep -q . || die 'Puerto 37125 ocupado'
  mariadb -Nse "SELECT COUNT(*) FROM mysql.user WHERE User='zynerwaba'" | grep -qx 0 || die 'Revise el acceso de root por socket o el usuario existente'
  [[ -z $(mariadb -Nse "SELECT SCHEMA_NAME FROM information_schema.SCHEMATA WHERE SCHEMA_NAME='zynerwaba'") ]] || die 'Ya existe la base zynerwaba'
  tmp=$(mktemp -d)
  trap 'rm -rf -- "$tmp"' EXIT
  cp package.json package-lock.json "$tmp/"
  chown -R nobody "$tmp"
  (cd "$tmp"; runuser -u nobody -- env HOME="$tmp" npm ci --ignore-scripts --omit=dev --no-fund --no-audit)
  mv "$tmp/node_modules" .
  chown -R root:root node_modules
  chmod -R a+rX node_modules
  useradd -r -U -M -s /usr/sbin/nologin zynerwaba
  install -d -o zynerwaba -g zynerwaba -m 700 data
  install -d -m 700 /etc/zynerwaba
  dbpass=$(openssl rand -hex 32)
  admin=$(openssl rand -hex 18)
  key=$(openssl rand -hex 48)
  session=$(openssl rand -hex 48)
  cat >"$envfile" <<ENV
NODE_ENV=production
PORT=37125
HOST=127.0.0.1
BASE_PATH=/panel
ZYNER_PUBLIC_ORIGIN=https://$domain
DB_HOST=127.0.0.1
DB_PORT=3306
DB_NAME=zynerwaba
DB_USER=zynerwaba
DB_PASSWORD=$dbpass
DB_POOL=5
CREDENTIALS_KEY=$key
SESSION_SECRET=$session
INITIAL_ADMIN_USER=admin
INITIAL_ADMIN_PASSWORD=$admin
ENV
  mariadb <<SQL
CREATE DATABASE zynerwaba CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
CREATE USER 'zynerwaba'@'127.0.0.1' IDENTIFIED BY '$dbpass';
GRANT SELECT, INSERT, UPDATE, DELETE ON zynerwaba.* TO 'zynerwaba'@'127.0.0.1';
SQL
  mariadb zynerwaba < db/schema.sql
  mariadb zynerwaba < db/ai.sql
  mariadb zynerwaba < db/inventario.sql
  install -m 644 deploy/zynerwaba.service "$unit"
  systemctl daemon-reload
  systemctl enable --now zynerwaba
fi
curl -fsS --retry 12 --retry-delay 2 --retry-connrefused -o /dev/null http://127.0.0.1:37125/panel/
echo 'Servicio local listo. Usuario admin. Clave inicial en /etc/zynerwaba/app.env.'
echo "Para HTTPS consulte README.md. Origen previsto: https://$domain/panel/"
