# SHOP CONNECT — Plateforme E-Commerce Multi-Commerçants

Plateforme professionnelle de commerce électronique multi-commerçants pour le Sénégal : boutiques indépendantes, fil produits & vidéos, messagerie en direct, panier multi-boutiques et paiements **Wave Business** ou **paiement à la livraison**.

## Stack technique
- **Frontend** : React 19, TypeScript, Vite, Tailwind CSS v4 (mode clair/sombre), Lucide Icons.
- **Base de données & Authentification** : Firebase Authentication + Cloud Firestore (`firestore.rules`).
- **Serveur Backend & Temps Réel** : Express (`server.ts`, Node.js 22+) avec téléversement média (`/api/media/*`), API Wave Business (`/api/payments/*`) et serveur WebSocket (`ws`) pour la présence en direct et la signalisation WebRTC.

## Installation locale
1. Installer les dépendances (Node.js **22.18+** requis) :
   ```bash
   npm install
   ```
2. Copier `.env.example` vers `.env` et ajuster les variables si nécessaire :
   ```bash
   cp .env.example .env
   ```
3. Lancer l'application en développement (port `3000`) :
   ```bash
   npm run dev
   ```

## Vérifications avant publication
```bash
npm run check
```
Cette commande exécute successivement `tsc --noEmit`, `eslint firestore.rules` et `vite build`.

## Publier sur GitHub

### 1. Envoyer le projet vers votre dépôt GitHub
```bash
git init
git add .
git commit -m "Initial commit - SHOP CONNECT"
git branch -M main
git remote add origin https://github.com/<votre-utilisateur>/<votre-depot>.git
git push -u origin main
```

### 2. Option A — Publication directe sur GitHub Pages (Frontend statique)
Un workflow GitHub Actions (`.github/workflows/deploy-pages.yml`) est déjà configuré :
1. Sur GitHub, ouvrez **Settings → Pages**.
2. Dans **Build and deployment → Source**, sélectionnez **GitHub Actions**.
3. À chaque `git push` sur `main`, le workflow détecte automatiquement le chemin GitHub Pages (`/<votre-depot>/`) et publie le site sur `https://<votre-utilisateur>.github.io/<votre-depot>/`.
4. **Important Firebase** : dans la [console Firebase](https://console.firebase.google.com/) (**Authentication → Settings → Authorized domains**), ajoutez votre domaine `<votre-utilisateur>.github.io` pour autoriser la connexion Google/E-mail.

> *Note* : GitHub Pages héberge uniquement le frontend statique (`dist/`). Pour activer aussi le serveur Express (`/api/media/*`, WebSocket `/ws`, API Wave Business live), déployez le serveur via l'Option B ci-dessous et définissez la variable `VITE_API_BASE_URL` dans les secrets/variables GitHub Actions.

### 3. Option B — Publication Full-Stack depuis GitHub (Render, Railway, Cloud Run)
Le dépôt inclut `render.yaml` et `Dockerfile` pour publier le frontend + le serveur Node.js ensemble :
- **Render** : connectez votre dépôt GitHub et sélectionnez le Blueprint (`render.yaml`), puis renseignez `APP_URL` et (optionnel) `WAVE_API_KEY` / `WAVE_WEBHOOK_SECRET`.
- **Railway / Cloud Run / VPS (Node 22+)** : build avec `npm ci && npm run build`, démarrage avec `NODE_ENV=production npm start` sur le port `3000` (ou `PORT`).
- N'oubliez pas d'ajouter votre domaine de production dans **Firebase Console → Authentication → Authorized domains** et de déployer les règles Firestore (`firebase deploy --only firestore:rules`).
