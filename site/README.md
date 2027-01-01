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
   | `phylytics.com` | `A` | adresse IP publique de la maison |
   | `www.phylytics.com` | `CNAME` | `phylytics.com` |

   Si l'adresse IP publique change, l'enregistrement `A` doit être mis à jour
   aussi. Avec Route 53, utiliser une copie de `deploy/update-route53-ip.sh`
   (avec `RECORD_NAME="phylytics.com"` et l'identifiant de la zone de ce domaine).
4. Dans Nginx Proxy Manager, ajouter un « Proxy Host » : noms `phylytics.com` et
   `www.phylytics.com`, schéma `http`, l'adresse `SITE_STATIC_IP`, port `80`.
   Onglet SSL : demander un certificat Let's Encrypt et activer « Force SSL ».

## En cas de problème

```bash
docker compose logs site
```

Les erreurs d'envoi commencent par `Contact :`.

Gmail demande un « mot de passe d'application » (validation en deux étapes activée),
pas le mot de passe du compte.
