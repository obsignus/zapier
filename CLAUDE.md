# Consignes pour Claude

## Git, CI et livraison

Regle de Jamal (25/10/2026), prioritaire sur le flux par defaut de l'app (worktree, branche
`claude/*`, PR). Copie de ses consignes globales, que les sessions cloud ne chargent pas :
elle doit figurer dans le CLAUDE.md de chaque depot.

- **Trunk-based** : commit sur `main` (depuis un worktree : `git fetch`, rebase si
  `origin/main` a avance, `git push origin HEAD:main`). Pas de PR sauf demande explicite.
  Branche de session supprimee apres fusion.
- **Un go = livre** : un go sur un changement vaut commit + fusion sur `main` + push, en une
  fois. Ne jamais redemander pour le push ni pour la fusion. Sans go : commiter, puis
  demander le go en une question. Une version poussee chez Zapier, sa promotion et sa
  soumission restent a part : go explicite (`promote` est un geste de Jamal).
- Une PR qui existe quand meme (session cloud, Dependabot) se fusionne dans le tour du go,
  jamais laissee en attente d'une relance.
- **Valider en local**, pas sur GitHub Actions : `npm test` tourne contre une doublure de
  l'API (nock), sans cle ni reseau, et `npx zapier-platform validate` applique les
  controles de Zapier. Pas de CI sur les pushes ; `ci.yml` se lance a la main
  (`workflow_dispatch`) avant une release. Regrouper les commits avant de pousser.
- **Chaque version publiee a son tag et sa release GitHub** (regle du 22/11/2026). Tag annote
  `X.Y.Z`, sans `v`, sur le commit pousse chez Zapier, pousse par sa ref
  (`git push origin refs/tags/X.Y.Z`, jamais `--tags`) ; le texte de la release reprend
  l'entree du CHANGELOG mot pour mot. Zapier se publie a la main (CLI), d'ou la procedure
  dans le README, section Development.
- **Depot suivi en « Watch → All Activity »** (regle du 10/12/2026).

## Ce depot

- Integration Zapier officielle de l'API Obsignus (`zapier-platform-core` 19, Node.js 22) :
  actions Time-Stamp File, Verify Time Stamp et Get Quota (`creates/`), logique dans
  `lib/obsignus.js`, lecture des ZIP dans `lib/zip.js` (copie de celle du serveur MCP).
- La cle ne part que vers `api.obsignus.com` (`middleware.js`), jamais vers l'hote d'un
  fichier. Le 429 sert a la fois a la limite de debit et a la limite du jour d'une cle de
  test : la relance automatique de Zapier est coupee pour l'API, chaque code est traite.
- Zapier donne 30 s a une etape : telechargement, horodatage et depot du dossier en
  partagent 27 (`OBSIGNUS_BUDGET_MS` pour les tests seulement).
- Jamais de cle live ni d'horodatage live depuis les tests ou un essai : un horodatage live
  consomme un vrai jeton. Un essai reel (`zapier-platform invoke`) se fait avec une cle de
  test (`obs_test_`). Ne jamais lire `~/.zapierrc`.
- Textes publics en anglais (README, CHANGELOG, libelles et aides des champs) : guillemets
  courbes, ni « ... » ni tiret cadratin, orthographe britannique. Aucun prix ; le
  prestataire n'est jamais nomme : « a qualified trust service provider under the EU eIDAS
  regulation » ; un horodatage n'est pas une signature. Le fichier passe par Zapier : dire
  que seule l'empreinte part chez Obsignus, pas que le document reste sur vos serveurs.
  `test/metadata.test.js` en verifie une partie.
- Meme comportement que le serveur MCP (`obsignus/mcp`) et le noeud n8n (`obsignus/n8n`) :
  empreinte par defaut, PDF horodate sur demande, dossier de preuve rendu tel quel,
  verification du dossier sans le dezipper. Une correction de l'un se reporte sur les autres.
