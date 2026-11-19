-- Sortie incomplète : laisser la contrainte CHECK "stock_movements_sortie_chk"
-- signaler les champs manquants, plutôt qu'un faux message de hiérarchie.
CREATE OR REPLACE FUNCTION gestock_movement_hierarchy() RETURNS trigger AS $$
BEGIN
  IF NEW."type" = 'SORTIE'
     AND NEW."department_id" IS NOT NULL AND NEW."direction_id" IS NOT NULL
     AND NEW."unit_id" IS NOT NULL AND NEW."service_id" IS NOT NULL THEN
    PERFORM gestock_check_org_hierarchy(NEW."department_id", NEW."direction_id", NEW."unit_id", NEW."service_id");
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
