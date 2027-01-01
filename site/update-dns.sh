#!/usr/bin/env bash
# Fait pointer contact.phylytics.com (Route 53) vers l'adresse IP publique actuelle.
# Utile seulement si cette adresse change : à planifier toutes les 15 minutes.
#
# Usage : HOSTED_ZONE_ID=Z123... ./update-dns.sh
# Nécessite l'AWS CLI, avec le droit route53:ChangeResourceRecordSets sur la zone.
set -euo pipefail

: "${HOSTED_ZONE_ID:?Renseigne HOSTED_ZONE_ID (zone Route 53 de phylytics.com)}"

# -f : ne jamais écrire une page d'erreur dans le DNS.
IP="$(curl -fsS --max-time 10 https://checkip.amazonaws.com)"

aws route53 change-resource-record-sets \
  --hosted-zone-id "$HOSTED_ZONE_ID" \
  --change-batch "{\"Changes\":[{\"Action\":\"UPSERT\",\"ResourceRecordSet\":{\"Name\":\"contact.phylytics.com\",\"Type\":\"A\",\"TTL\":300,\"ResourceRecords\":[{\"Value\":\"$IP\"}]}}]}"
