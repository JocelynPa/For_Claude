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

3. Chez le fournisseur DNS de `phylytics.com`, créer :

   | Nom | Type | Valeur |
   |---|---|---|
   | `contact.phylytics.com` | `A` | adresse IP publique de la maison |

   Si l'adresse IP publique change, l'enregistrement doit suivre. Avec Route 53,
   planifier `update-dns.sh` (depuis ce dossier) toutes les 15 minutes :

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
