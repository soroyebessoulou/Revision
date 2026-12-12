# Yebe Révision - mise en ligne

## 1. Supabase (gratuit)
1. Créez un projet sur supabase.com.
2. SQL Editor : collez les deux `create table` en bas de `server.js`, puis Run.
3. Project Settings > API : copiez l'URL et la clé `service_role` (secrète, jamais dans l'interface).

## 2. Wave Business
1. Obtenez l'accès Wave Checkout (API) et votre clé API.
2. Dans le portail Wave, créez un webhook vers `https://VOTRE-DOMAINE/api/wave-webhook` et copiez son secret.

## 3. Hébergement (Render.com, par exemple)
1. Mettez ce dossier dans un dépôt GitHub privé.
2. Render > New > Web Service > ce dépôt. Build : `npm install`. Start : `npm start`.
3. Ajoutez les variables de `.env.example` (APP_URL = l'adresse Render).
4. Testez : ouvrez l'adresse, connectez-vous, payez 1 000 F, vérifiez que le Premium s'active.

## 4. SMS de connexion
Branchez un fournisseur SMS (Orange SMS API CI, Infobip, Twilio...) dans la fonction `sendSms` de `server.js`.
Sans cela, le code de connexion s'affiche seulement dans les logs du serveur (utile pour tester).

## À savoir
- Le contenu Premium est dans la page : un élève expert pourrait le lire sans payer. Pour le protéger vraiment, il faudra servir les questions Premium depuis le serveur après vérification de l'abonnement.
- Les codes SMS sont gardés en mémoire : redémarrer le serveur les efface (sans gravité).
