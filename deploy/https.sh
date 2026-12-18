#!/usr/bin/env bash
set -euo pipefail
cd /opt/zynerwaba
domain=$(sed -n 's|^ZYNER_PUBLIC_ORIGIN=https://||p' /etc/zynerwaba/app.env)
address=${1:-*}
[[ $domain =~ ^[a-z0-9.-]+$ && ( $address == '*' || $address =~ ^[0-9.]+$ ) ]] || exit 1
if [[ -d /etc/httpd/conf.d ]]; then
  conf=/etc/httpd/conf.d/zz-zynerwaba.conf
  service=httpd
  check=(httpd -t)
else
  conf=/etc/apache2/conf-enabled/zz-zynerwaba.conf
  service=apache2
  check=(apache2ctl -t)
fi
[[ ! -e $conf ]] || { echo "Ya existe $conf"; exit 1; }
root=/var/www/html/zynerwaba-acme
install -d -m755 "$root"
render(){ sed "s/@DOMAIN@/$domain/g;s/@ADDRESS@/$address/g" deploy/apache.conf; }
apply(){ "${check[@]}" && systemctl reload "$service"; }
render | sed '/^<VirtualHost .*:443>/,$d' >"$conf"
if ! apply; then rm -f "$conf"; exit 1; fi
if ! certbot certonly --webroot -w "$root" -d "$domain" --deploy-hook "systemctl reload $service"; then
  rm -f "$conf"; apply; exit 1
fi
render >"$conf"
if ! apply; then rm -f "$conf"; apply; exit 1; fi
curl -fsS --retry 3 "https://$domain/panel/" -o /dev/null
echo "https://$domain/panel/"
