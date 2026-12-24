# Déploiement — NAS UGREEN (Docker) avec domaine Route 53

Héberge le backend, Postgres et le proxy de signature Tesla en continu sur
votre NAS, derrière `companion.jp-engineering.fr` (Route 53), avec TLS géré par
votre instance **Nginx Proxy Manager** existante. Étape intermédiaire avant
un déploiement AWS — l'architecture (Docker Compose) est directement
portable.

`tesla-http-proxy` n'est **jamais exposé à Internet** : seul `backend` lui
parle, sur le réseau Docker interne. `backend` publie son port 3000 sur le
réseau local du NAS (pas via le routeur) pour que NPM puisse le joindre ;
seul NPM (443/80, déjà en place) est réellement exposé à Internet.

## 1. Prérequis

- Docker + Docker Compose sur le NAS (via l'app Docker du NAS ; activez SSH
  si besoin pour lancer les commandes ci-dessous)
- AWS CLI configuré (pour Route 53), si vous utilisez le script d'IP
  dynamique
- Les clés déjà générées sur votre Mac (`backend/keys/private-key.pem`,
  `public-key.pem`, `proxy-tls.key`, `proxy-tls.crt` — voir
  `backend/keys/README.md`). Copiez tout le dossier `backend/keys/` sur le
  NAS, au même chemin relatif que dans ce dépôt (`../backend/keys` vu depuis
  `deploy/`).

## 2. DNS (Route 53)

Créez un enregistrement `A` pour `companion.jp-engineering.fr` pointant vers
votre IP publique domicile.

- **IP fixe** : créez l'enregistrement une fois dans la console Route 53 (ou
  CLI), c'est tout.
- **IP dynamique** (cas le plus courant en résidentiel) : remplissez
  `HOSTED_ZONE_ID` dans `deploy/update-route53-ip.sh`, puis planifiez son
  exécution régulière (cron ou planificateur de tâches du NAS), ex. toutes
  les 15 minutes.

## 3. Routeur

Rien à faire ici si NPM reçoit déjà le trafic 80/443 pour vos autres
services — on ajoute juste un nouveau Proxy Host dans NPM, pas un nouveau
point d'entrée réseau.

## 4. Tesla Developer

Dans le portail https://developer.tesla.com, mettez à jour :
- **Allowed Origin(s)** : `https://companion.jp-engineering.fr`
- **Allowed Redirect URI(s)** : `https://companion.jp-engineering.fr/auth/tesla/callback`

## 5. Configuration

```bash
cd deploy
cp .env.example .env
```

Renseignez `.env` : `POSTGRES_PASSWORD` (et son écho dans `DATABASE_URL`),
`JWT_SECRET`, `TESLA_CLIENT_ID`/`TESLA_CLIENT_SECRET` (repris du portail
Tesla Developer). `TESLA_REDIRECT_URI` est déjà pré-rempli pour
`companion.jp-engineering.fr`.

## 6. Lancer

```bash
docker compose up -d --build
```

Premier démarrage : la construction de `tesla-http-proxy` clone et compile
Go depuis les sources (peut prendre quelques minutes).

Les trois conteneurs (`backend`, `postgres`, `tesla-proxy`) ont chacun leur
propre IP fixe sur le LAN via un réseau macvlan (`BACKEND_STATIC_IP`,
`POSTGRES_STATIC_IP`, `TESLA_PROXY_STATIC_IP` dans `.env`), en plus de
rester joignables entre eux par nom de service sur le réseau Docker interne.
Vérifiez que le backend répond avant de configurer NPM :

```bash
curl -i http://<BACKEND_STATIC_IP>:3000/health
```

⚠️ `tesla-proxy` était volontairement sans aucune présence réseau LAN
auparavant (uniquement joignable par `backend`, jamais par le reste du
réseau) — il détient la clé privée qui signe les commandes véhicule. Le
mettre sur le macvlan le rend désormais joignable par n'importe quel
appareil de votre réseau local. Restreignez l'accès au niveau du
routeur/firewall du LAN si vous voulez conserver cette isolation.

Un réseau macvlan isole en général le conteneur de l'hôte Docker lui-même
et des conteneurs restés en réseau bridge classique — donc NPM doit être
rattaché à ce **même** réseau macvlan pour pouvoir joindre ces IP (déjà le
cas ici).

## 6bis. Proxy Host dans Nginx Proxy Manager

Dans l'interface NPM, **Proxy Hosts → Add Proxy Host** :

- **Domain Names** : `companion.jp-engineering.fr`
- **Forward Hostname / IP** : `<BACKEND_STATIC_IP>` (la valeur définie dans
  `deploy/.env`)
- **Forward Port** : `3000`
- Onglet **SSL** : demandez un certificat Let's Encrypt, activez **Force
  SSL** et **HTTP/2**

## 7. Migration de la base

`backend` ayant une IP macvlan fixe, `docker compose run` (qui crée un
nouveau conteneur) entre en conflit avec le conteneur déjà en cours
d'exécution sur cette même IP (`Error response from daemon: failed to set
up container networking: Address already in use`). Utilisez `exec` à la
place, qui exécute la commande **dans** le conteneur déjà lancé :

```bash
docker compose exec backend npm run prisma:deploy
```

## 8. Enregistrement partner account Tesla

Comme le domaine a changé, l'enregistrement partner (voir
`backend/keys/README.md`) doit être refait pour ce nouveau domaine :

```bash
docker compose exec backend npm run tesla:register-partner:built
```

## 9. Pairage de la clé virtuelle

Le domaine ayant changé, réappairez la clé virtuelle sur le véhicule (sur
l'iPhone du propriétaire, dans Safari) :

```
https://tesla.com/_ak/companion.jp-engineering.fr
```

## 10. Mettre à jour l'app iOS

Dans `ios/project.yml`, `API_BASE_URL: https://companion.jp-engineering.fr`, puis
`xcodegen generate` et rebuild. Plus besoin d'ngrok ni de laisser le Mac
allumé.

## Vérifications

```bash
curl -i https://companion.jp-engineering.fr/health
curl -i https://companion.jp-engineering.fr/.well-known/appspecific/com.tesla.3p.public-key.pem
```

## 11. Fleet Telemetry (timeline Sentry réelle)

Optionnel — sans ça, l'onglet Sentry affiche une liste vide (plus de mock,
mais rien de réel tant que cette section n'est pas faite). Permet de
recevoir en direct l'état Sentry (`SentryModeState` : Off/Idle/Armed/
Aware/Panic) et la connectivité du véhicule, streamés par la voiture
elle-même — voir la conversation précédente pour le détail des sources
vérifiées (`teslamotors/fleet-telemetry`, `teslamotors/vehicle-command`).

⚠️ Le format exact du payload d'abonnement (`POST
/vehicles/:id/telemetry/subscribe`) est basé sur le code source de
`tesla-http-proxy` et de la documentation tierce, pas vérifié de bout en
bout contre un véhicule réel (la doc officielle bloquait mes requêtes
automatisées pendant la rédaction). Test réel nécessaire à l'étape 11.7.

**Important** : ce service fait du **mTLS en direct** — contrairement à
`backend`, il ne peut **pas** passer par NPM (la terminaison TLS doit se
faire directement dans le conteneur pour valider le certificat client du
véhicule). Il lui faut son propre point d'entrée réseau.

⚠️ **Ne créez surtout pas de Proxy Host NPM pour ce sous-domaine**, même
par réflexe (sur le modèle de `companion.jp-engineering.fr`). NPM
terminerait le TLS avec son propre certificat puis relaierait vers
`fleet-telemetry` en HTTP simple par défaut — ce qui casse le mTLS sans
erreur explicite côté NPM, et produit côté `fleet-telemetry` des
`http: TLS handshake error ...: client sent an HTTP request to an HTTPS
server` en boucle. La redirection doit passer **uniquement** par la
règle de port du routeur/firewall (§11.4), directement vers
`<FLEET_TELEMETRY_STATIC_IP>`.

### 11.1 Sous-domaine dédié

Créez un enregistrement DNS `A` pour `telemetry.jp-engineering.fr` (ou le
nom choisi dans `FLEET_TELEMETRY_HOSTNAME`) — **distinct** du domaine
principal, et qui ne doit **pas contenir "tesla"**. Même remarque que pour
le domaine principal concernant l'IP dynamique (§2).

### 11.2 Configuration

Complétez dans `.env` : `FLEET_TELEMETRY_STATIC_IP` (IP macvlan dédiée),
`FLEET_TELEMETRY_HOSTNAME`, `FLEET_TELEMETRY_CA_FILE` (garder en cohérence
avec le hostname), `AWS_ACCESS_KEY_ID`/`AWS_SECRET_ACCESS_KEY`
(permissions Route 53 uniquement, comme pour `update-route53-ip.sh`),
`LETSENCRYPT_EMAIL`.

Dans `deploy/fleet-telemetry-config.json`, remplacez les deux occurrences
de `REPLACE_WITH_FLEET_TELEMETRY_HOSTNAME` par votre hostname exact.

### 11.3 Certificat (DNS-01 via Route 53)

```bash
docker compose run --rm certbot
```

Ne fait pas partie de `docker compose up` — à relancer manuellement avant
expiration (~90 jours), ou planifiez via cron. C'est la **même commande**
pour l'émission initiale et le renouvellement : `certbot certonly` sur un
certificat encore valide se contente d'afficher "not yet due for renewal"
et ne fait rien, pas besoin d'une commande `renew` séparée.

### 11.4 Routeur

Redirigez le port externe défini dans `FLEET_TELEMETRY_PORT` (`8443` par
défaut, **pas 443**) vers `<FLEET_TELEMETRY_STATIC_IP>:443`.

⚠️ Port externe **différent de 443 obligatoire** si votre reverse proxy
(NPM) écoute déjà le port 443 sur la même IP publique : avec une seule IP
publique, deux règles NAT ne peuvent pas cibler le même port externe vers
deux IP internes différentes sans routage par nom d'hôte (SNI), que
`fleet-telemetry` ne fait pas (pas de virtual-hosting, contrairement à
NPM). En pratique, la règle existante pour NPM capte alors tout le trafic
port 443, et `fleet-telemetry` ne reçoit jamais rien — vécu en conditions
réelles, voir aussi l'avertissement NPM plus bas. Le port interne
d'écoute du conteneur reste 443 (`fleet-telemetry-config.json`) ; seul le
port externe/NAT et la valeur envoyée au véhicule (`FLEET_TELEMETRY_PORT`)
changent.

### 11.5 Lancer

```bash
docker compose up -d redis fleet-telemetry
docker compose logs fleet-telemetry --tail 30
```

### 11.6 Migration de la base

```bash
docker compose exec backend npm run prisma:deploy
```

### 11.7 Abonner un véhicule

Depuis l'app iOS, récupérez votre token de session (ou utilisez un outil
comme Charles Proxy / les logs backend), puis :

```bash
curl -X POST https://companion.jp-engineering.fr/vehicles/<VIN>/telemetry/subscribe \
  -H "Authorization: Bearer <votre JWT app>" \
  -H "Content-Type: application/json" \
  -d '{"intervalSeconds": 10}'
```

Si Tesla renvoie une erreur ici, c'est le signal que le format du payload
(§ ci-dessus) doit être ajusté — la réponse d'erreur de Tesla est
généralement explicite sur le champ en cause.

⚠️ Nécessite un firmware véhicule **2023.20.6 ou supérieur** (certains
Model S/X plus anciens ne sont pas compatibles) — voir le README de
`teslamotors/fleet-telemetry`.

Si votre véhicule était déjà abonné **avant** l'ajout du champ `Soc`
(niveau de batterie, utilisé pour afficher la conso pendant une session
Sentry — voir `backend/src/telemetry/ingestor.ts`), relancez cette même
commande une fois le backend redéployé : la config envoyée au véhicule
n'est mise à jour qu'à l'appel de `/telemetry/subscribe`, pas
automatiquement.

Une réponse `{"updated_vehicles":1}` confirme seulement que **Tesla a
accepté la demande** — pas que le véhicule a effectivement récupéré la
config ni ouvert la connexion. Vérifiez l'état réel avant de conclure à
un échec :

```bash
curl -s https://companion.jp-engineering.fr/vehicles/<VIN>/telemetry/status \
  -H "Authorization: Bearer <votre JWT app>" | jq
```

`"synced": true` confirme que le véhicule a bien récupéré et appliqué la
config. Si `synced` reste `false` après plusieurs minutes (le véhicule
doit être éveillé et en ligne pour synchroniser), ou si des erreurs sont
remontées, interrogez :

```bash
curl -s https://companion.jp-engineering.fr/vehicles/<VIN>/telemetry/errors \
  -H "Authorization: Bearer <votre JWT app>" | jq
```

### 11.8 Vérifier

```bash
docker compose logs backend --tail 30 | grep -i telemetry
```

Puis, dans l'app iOS, l'onglet Sentry devrait commencer à recevoir de
vraies entrées à la prochaine transition d'état Sentry (activer/désactiver
Sentry Mode depuis l'app Tesla officielle pour tester rapidement).

## 12. Action automatique sur détection Sentry

Dans **Réglages**, l'utilisateur peut choisir une action déclenchée
automatiquement par le backend (pas par l'app, donc ça marche même app
fermée) à chaque entrée "activité détectée" : klaxon, phares, verrouillage
des portes, ou aucune. Stocké côté backend (`sentryAutoAction` sur
`User`, via `GET`/`PATCH /settings`), lu par l'ingestor à chaque
détection.

⚠️ Le son "pet" (haut-parleur extérieur, commande Tesla `remote_boombox`)
n'est **pas** proposé : `tesla-http-proxy` (le proxy de signature officiel
dont dépend toute commande signée dans ce projet) le marque explicitement
`command not implemented` dans son code source — impossible à fiabiliser
avec l'infra actuelle.

## 13. Notifications push (APNs)

Optionnel — envoie une notification à chaque entrée "activité détectée"
(aware/panic) sur le flux Fleet Telemetry. Nécessite Fleet Telemetry déjà
fonctionnel (§11) et un compte développeur Apple.

### 13.1 Générer la clé APNs

Dans [developer.apple.com](https://developer.apple.com) → **Certificates,
Identifiers & Profiles → Keys** → créez une nouvelle clé avec **Apple Push
Notifications service (APNs)** cochée. Téléchargez le fichier `.p8`
(non re-téléchargeable ensuite — conservez-le), notez le **Key ID** affiché
et votre **Team ID** (en haut à droite de la page, ou dans Membership).

### 13.2 Configuration

Dans `deploy/.env` :
- `APNS_KEY_ID` : le Key ID de la clé générée
- `APNS_TEAM_ID` : votre Team ID Apple Developer
- `APNS_AUTH_KEY` : le contenu du fichier `.p8` (le bloc `-----BEGIN
  PRIVATE KEY----- ... -----END PRIVATE KEY-----` complet, sur une seule
  ligne avec `\n` littéraux — la variable d'environnement ne peut pas
  contenir de vrais retours à la ligne)
- `APNS_BUNDLE_ID` : `com.teslacompanion.app` (déjà la valeur par défaut,
  doit correspondre à `PRODUCT_BUNDLE_IDENTIFIER` dans `ios/project.yml`)
- `APNS_PRODUCTION` : `false` tant que l'app est installée via Xcode en
  direct (device de développement) — passez à `true` seulement après
  distribution via TestFlight ou l'App Store, l'environnement APNs
  (sandbox vs production) doit correspondre à comment l'app a été
  installée, sinon les pushs échouent silencieusement.

```bash
docker compose up -d backend
```

### 13.3 Activer côté app

Dans l'app iOS, **Réglages → Alertes Sentinel** (activé par défaut) — au
premier lancement authentifié, l'app demande la permission de notification
puis enregistre le token auprès du backend (`POST /settings/device-token`).
Rien à faire côté NAS/serveur au-delà de la configuration `.env` ci-dessus.

## 14. Sauvegarde automatique de la base de données

Une migration de stockage sur le NAS a déjà fait disparaître silencieusement
le volume Docker `postgres-data` (Docker, ne retrouvant plus l'ancien
volume, en a recréé un vide avec le même nom — aucune erreur, juste une
base vide au redémarrage). `deploy/backup-postgres.sh` exporte la base tous
les jours vers un dossier partagé ordinaire (pas dans `@docker/volumes/...`
— ce chemin caché est justement ce qui a été perdu), pour que ça survive à
un futur incident de ce type et que ce soit visible par Hyper
Backup/Cloud Sync si vous voulez une copie hors NAS.

### 14.1 Lancer manuellement une première fois

```bash
cd deploy
./backup-postgres.sh
```

Vérifiez qu'un fichier `tesla_companion-AAAAMMJJ-HHMMSS.sql.gz` non vide
apparaît dans `/volume1/docker/backups/postgres` (ajustez ce chemin en tête
du script si votre dossier de dépôt n'est pas sous `/volume1/docker`).

### 14.2 Planifier l'exécution quotidienne

Dans le Planificateur de tâches du NAS (DSM → Panneau de configuration →
Planificateur de tâches → Créer → Tâche déclenchée → Script défini par
l'utilisateur), même principe que pour `update-route53-ip.sh` (§2) :
tous les jours, exécutez :

```bash
/volume1/docker/deploy/backup-postgres.sh >> /volume1/docker/backups/postgres/backup.log 2>&1
```

(adaptez le chemin au dépôt réel sur votre NAS). Conservation par défaut :
14 jours (`RETENTION_DAYS` dans le script) — les fichiers plus anciens sont
supprimés automatiquement à chaque exécution.

### 14.3 Restaurer une sauvegarde

```bash
cd deploy
gunzip -c /volume1/docker/backups/postgres/tesla_companion-AAAAMMJJ-HHMMSS.sql.gz \
  | docker compose exec -T postgres psql -U tesla_companion tesla_companion
```

⚠️ Ceci rejoue le dump sur la base **existante** — si des tables créées
après coup (par `prisma migrate deploy`) existent déjà, attendez-vous à des
erreurs "already exists" sur ces tables précises (sans incidence sur les
données déjà restaurées). Pour une restauration propre sur une base vide,
repartez d'un volume fraîchement initialisé (§7) avant de rejouer le dump.

## Mises à jour

```bash
git pull
docker compose up -d --build
```
