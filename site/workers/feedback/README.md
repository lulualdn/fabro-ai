# Worker d'avis Fabro (non déployé)

Reçoit les avis envoyés depuis le bandeau d'avis de Fabro (rien ne part sans clic).

1. `npx wrangler d1 create fabro-feedback`, puis mettre l'id dans `wrangler.toml`.
2. `npx wrangler d1 execute fabro-feedback --remote --file schema.sql`
3. `npx wrangler deploy`, et brancher le domaine `feedback.fabro.ufstudios.eu` (adresse attendue par l'appli),
   ou régler `feedbackUrl` dans les réglages.
