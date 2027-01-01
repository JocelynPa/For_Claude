# Site de contact

Une page avec un formulaire, qui envoie chaque message par e-mail (PHP + PHPMailer).
Pas de base de données.

## Mise en ligne sur le NAS

1. Copier la configuration, puis la remplir :

   ```bash
   cp .env.example .env
   ```

2. Démarrer le site, depuis ce dossier :

   ```bash
   docker compose up -d --build
   ```

3. Dans Route 53, zone `phylytics.com`, créer un seul enregistrement.

   **Option simple**, si `deploy/update-route53-ip.sh` tourne déjà sur le NAS :

   | Nom | Type | Valeur |
   |---|---|---|
   | `contact.phylytics.com` | `CNAME` | `companion.jp-engineering.fr` |

   Le sous-domaine suit alors les changements d'adresse IP, sans rien planifier.

   **Sinon**, un enregistrement `A` vers l'adresse IP publique de la maison, mis à
   jour en planifiant `update-dns.sh` (AWS CLI requise) toutes les 15 minutes :

   ```bash
   HOSTED_ZONE_ID=identifiant-de-la-zone ./update-dns.sh
   ```

4. Dans Nginx Proxy Manager, ajouter un « Proxy Host » : nom
   `contact.phylytics.com`, schéma `http`, l'adresse `SITE_STATIC_IP`, port `80`.
   Onglet SSL : demander un certificat Let's Encrypt et activer « Force SSL ».

## En cas de problème

```bash
docker compose logs site
```

Les erreurs d'envoi commencent par `Contact :`.

Gmail demande un « mot de passe d'application » (validation en deux étapes activée),
pas le mot de passe du compte.
