#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
umask 077
docker compose version >/dev/null
docker info >/dev/null
command -v openssl >/dev/null
command -v curl >/dev/null
if [[ ! -e .env ]]; then
  domain=${1:-}
  if [[ -z "$domain" ]]; then read -rp "Dominio público sin https:// : " domain; fi
  if ! [[ "$domain" =~ ^([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$ ]]; then
    echo "Dominio inválido. Use minúsculas y sin ruta." >&2; exit 1
  fi
  volumes=$(docker volume ls -q --filter label=com.docker.compose.project=zynervoxwaba)
  [[ -z "$volumes" ]] || { echo "Existen volúmenes. Restaure el .env original antes de continuar."; exit 1; }
  db=$(openssl rand -hex 32)
  key=$(openssl rand -hex 32)
  session=$(openssl rand -hex 48)
  pass=$(openssl rand -hex 16)
  (set -C; printf '%s\n' "DOMAIN=$domain" "DB_PASSWORD=$db" "SESSION_SECRET=$session" "CREDENTIALS_KEY=$key" "INITIAL_ADMIN_PASSWORD=$pass" >.env)
  echo 'Usuario admin. Contraseña inicial guardada en .env como INITIAL_ADMIN_PASSWORD.'
fi
chmod 600 .env
domain=$(sed -n 's/^DOMAIN=//p' .env)
[[ -z "${1:-}" || "$1" == "$domain" ]] || { echo "Dominio distinto del .env existente"; exit 1; }
docker compose config -q
docker compose up -d --build --wait --wait-timeout 240
echo "Comprobando https://$domain/panel/"
for i in {1..30}; do
  if curl -fsS --max-time 5 --resolve "$domain:443:127.0.0.1" "https://$domain/panel/" -o /dev/null 2>/dev/null; then
    echo "Listo: https://$domain/panel/"; exit 0
  fi
  sleep 4
done
echo 'HTTPS aún no responde. Revise DNS, puertos y docker compose logs --tail 30 proxy.' >&2
exit 1
