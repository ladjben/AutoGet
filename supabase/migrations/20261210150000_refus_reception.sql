BEGIN;

ALTER TABLE public.entrees
  ADD COLUMN IF NOT EXISTS refused_by uuid REFERENCES public.comptes(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS refused_at timestamptz,
  DROP CONSTRAINT IF EXISTS entrees_statut_check;
ALTER TABLE public.entrees ADD CONSTRAINT entrees_statut_check
  CHECK (statut IN ('en_attente', 'valide', 'litige', 'refuse'));
COMMENT ON COLUMN public.entrees.statut IS 'en_attente, valide, litige ou refuse';

-- Les anciens clients peuvent encore essayer de valider une fiche déjà ouverte.
CREATE OR REPLACE FUNCTION public.guard_reception_refusal()
RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $$
BEGIN
  IF OLD.statut = 'refuse' AND NEW.statut IS DISTINCT FROM OLD.statut THEN
    RAISE EXCEPTION 'Cette réception a déjà été refusée.';
  END IF;
  IF NEW.statut = 'refuse' AND OLD.statut IS DISTINCT FROM 'refuse' THEN
    IF OLD.statut IS DISTINCT FROM 'en_attente' THEN
      RAISE EXCEPTION 'Cette réception a déjà été traitée.';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM public.comptes
                   WHERE id = NEW.refused_by AND active AND role IN ('admin', 'employe', 'user')) THEN
      RAISE EXCEPTION 'Compte de réception requis.' USING ERRCODE = '42501';
    END IF;
    NEW.refused_at := now();
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS guard_reception_refusal ON public.entrees;
CREATE TRIGGER guard_reception_refusal BEFORE UPDATE OF statut ON public.entrees
  FOR EACH ROW EXECUTE FUNCTION public.guard_reception_refusal();

-- Sérialise l’édition des lignes avec le refus, y compris depuis un autre onglet.
CREATE OR REPLACE FUNCTION public.guard_refused_reception_lines()
RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $$
DECLARE
  parent_status text;
BEGIN
  FOR parent_status IN
    SELECT statut FROM public.entrees
    WHERE id IN (CASE WHEN TG_OP <> 'INSERT' THEN OLD.entree_id END,
                 CASE WHEN TG_OP <> 'DELETE' THEN NEW.entree_id END)
    ORDER BY id FOR SHARE
  LOOP
    IF parent_status = 'refuse' THEN
      RAISE EXCEPTION 'Cette réception a déjà été refusée.';
    END IF;
  END LOOP;
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS guard_refused_reception_lines ON public.entree_lignes;
CREATE TRIGGER guard_refused_reception_lines BEFORE INSERT OR UPDATE OR DELETE ON public.entree_lignes
  FOR EACH ROW EXECUTE FUNCTION public.guard_refused_reception_lines();

-- Garder les calculs de prix et de litiges déjà installés sur chaque base.
-- Les vues et agrégats dépendants conservent leurs colonnes et leurs droits.
DO $$
DECLARE
  definition text := rtrim(pg_get_viewdef('public.v_entree_lignes_detail'::regclass), E'; \n\t');
BEGIN
  IF position('autoget_reception_visible' IN definition) = 0 THEN
    EXECUTE format(
      'CREATE OR REPLACE VIEW public.v_entree_lignes_detail AS
       SELECT * FROM (%s) AS autoget_reception_visible
       WHERE autoget_reception_visible.statut IS DISTINCT FROM %L',
      definition, 'refuse');
  END IF;
END;
$$;

COMMIT;
