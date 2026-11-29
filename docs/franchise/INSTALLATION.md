# Candidatures franchise COSMOS

## AutoGet
La rubrique **Candidatures franchise** est réservée aux administrateurs. Elle réutilise la session et le mot de passe de WhatsApp Marketing. Les demandes sont stockées dans les tables privées `marketing.franchise_*`, sans accès navigateur Supabase.

Fonctions : recherche, filtres par statut, cartes clients, téléphone et WhatsApp, fiche complète, notes horodatées, prochain rappel, historique et détection des modifications simultanées. Les rappels sont affichés dans AutoGet ; ils ne déclenchent pas de notification automatique.

## Raccorder Shopify
Dans Boutique en ligne → Thèmes → Modifier le code, remplacer entièrement `sections/cosmos_franchise.liquid` par le fichier fourni. Le modèle de page `page.franchise.liquid` existant reste inchangé. Si la page n’existe pas, créer ce modèle avec `{% section 'cosmos_franchise' %}`, puis l’attribuer à la page Franchise.

Le formulaire enregistre d’abord la demande dans AutoGet, puis soumet le formulaire de contact Shopify pour conserver l’e-mail. Shopify envoie ce dernier à l’adresse d’expéditeur définie dans Paramètres → Notifications. La réception effective de cet e-mail doit être testée depuis le thème publié. Un éventuel CAPTCHA Shopify reste applicable.

Sans JavaScript, seul l’e-mail Shopify est envoyé. En cas d’échec AutoGet, le formulaire affiche une erreur et conserve les champs, sans annoncer une réussite. Une clé de demande évite les doublons lors des nouvelles tentatives identiques.

## Vérification après installation
Envoyer une candidature fictive identifiable depuis le site, vérifier sa présence dans AutoGet, ouvrir la fiche, enregistrer une note et un rappel puis recharger. Vérifier séparément la réception de l’e-mail. Ne pas utiliser des coordonnées de tiers pour ce test.

## Notifications
Le bouton WhatsApp ouvre une conversation avec le candidat ; il ne lui envoie aucun message automatiquement. L’alerte automatique au propriétaire sur WhatsApp n’est pas activée : elle nécessite un modèle Meta approuvé et le raccordement de l’envoi. Le modèle préparatoire demeure dans `cosmos-franchise/notifications/` du dossier livré.

## Installation serveur
Exécuter `sql/franchise-leads.sql` avec le compte administrateur Supabase avant le déploiement. Les API privées exigent la session administrateur ; l’entrée publique n’accepte que les origines COSMOS autorisées, valide les champs, limite les soumissions et ne retourne aucune donnée personnelle. Les données restent accessibles à l’équipe administrateur via AutoGet. La limite d’origine seule n’est pas une protection antibot ; les campagnes de spam importantes nécessiteraient un CAPTCHA serveur supplémentaire.
