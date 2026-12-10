-- Sur une base de test contenant le schéma fournisseur et la migration de refus.
BEGIN;
DO $$
DECLARE
  supplier uuid;
  product uuid;
  actor uuid;
  outsider uuid;
  target uuid;
  other_entry uuid;
  line_id uuid;
BEGIN
  INSERT INTO fournisseurs(nom) VALUES ('Test refus') RETURNING id INTO supplier;
  INSERT INTO produits(nom, prix_achat) VALUES ('Modèle test', 1000) RETURNING id INTO product;
  INSERT INTO comptes(username, password, nom, role)
    VALUES (gen_random_uuid()::text, 'fixture', 'Réception', 'employe') RETURNING id INTO actor;
  INSERT INTO comptes(username, password, nom, role)
    VALUES (gen_random_uuid()::text, 'fixture', 'Fournisseur', 'fournisseur') RETURNING id INTO outsider;
  INSERT INTO entrees(date, fournisseur_id) VALUES (current_date, supplier) RETURNING id INTO target;
  INSERT INTO entrees(date, fournisseur_id) VALUES (current_date, supplier) RETURNING id INTO other_entry;
  INSERT INTO entree_lignes(entree_id, produit_id, quantite, quantite_recue) VALUES (target, product, 7, 3) RETURNING id INTO line_id;

  BEGIN
    UPDATE entrees SET statut = 'refuse', refused_by = outsider WHERE id = target;
    RAISE EXCEPTION 'Un compte fournisseur a pu refuser la réception';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;

  UPDATE entrees SET statut = 'refuse', refused_by = actor WHERE id = target AND statut = 'en_attente';
  ASSERT FOUND, 'Refus non enregistré';
  ASSERT EXISTS (SELECT 1 FROM entrees WHERE id = target AND statut = 'refuse'
                 AND refused_by = actor AND refused_at IS NOT NULL AND validated_at IS NULL);
  ASSERT EXISTS (SELECT 1 FROM entree_lignes WHERE id = line_id AND quantite = 7);
  ASSERT NOT EXISTS (SELECT 1 FROM v_entree_lignes_detail WHERE entree_id = target);
  ASSERT EXISTS (SELECT 1 FROM v_fournisseur_dashboard WHERE fournisseur_id = supplier
                 AND montant_du = 0 AND paires_recues = 0 AND paires_envoyees = 0);
  ASSERT NOT EXISTS (SELECT 1 FROM notifications WHERE entree_id = target);
  ASSERT EXISTS (SELECT 1 FROM entrees WHERE id = other_entry AND statut = 'en_attente');

  UPDATE entrees SET statut = 'refuse', refused_by = actor WHERE id = target AND statut = 'en_attente';
  ASSERT NOT FOUND, 'Un second refus a modifié la réception';
  BEGIN
    UPDATE entrees SET statut = 'valide' WHERE id = target;
    RAISE EXCEPTION 'La validation tardive aurait dû échouer' USING ERRCODE = '23514';
  EXCEPTION WHEN raise_exception THEN
    ASSERT SQLERRM = 'Cette réception a déjà été refusée.';
  END;
  BEGIN
    UPDATE entree_lignes SET quantite_recue = 5 WHERE id = line_id;
    RAISE EXCEPTION 'La modification tardive aurait dû échouer' USING ERRCODE = '23514';
  EXCEPTION WHEN raise_exception THEN
    ASSERT SQLERRM = 'Cette réception a déjà été refusée.';
  END;

  INSERT INTO entree_lignes(entree_id, produit_id, quantite, quantite_recue)
    VALUES (other_entry, product, 2, 2);
  UPDATE entrees SET statut = 'valide' WHERE id = other_entry;
  ASSERT EXISTS (SELECT 1 FROM v_fournisseur_dashboard WHERE fournisseur_id = supplier
                 AND montant_du = 2000 AND paires_recues = 2 AND paires_envoyees = 2);
  UPDATE entrees SET statut = 'refuse', refused_by = actor WHERE id = other_entry AND statut = 'en_attente';
  ASSERT NOT FOUND, 'Une réception validée a été refusée';
END;
$$;
ROLLBACK;
