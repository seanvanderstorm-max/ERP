-- Phase 5L: supplier (AP) opening declarations beside customer openings.
-- One accepted declaration per kind instead of one per entity.
ALTER TABLE roof_ops.opening_record DROP CONSTRAINT opening_record_kind_check;
ALTER TABLE roof_ops.opening_record ADD CONSTRAINT opening_record_kind_check CHECK(kind IN('opening_balance','supplier_opening'));
DROP INDEX roof_ops.opening_one_accepted;
CREATE UNIQUE INDEX opening_one_accepted_per_kind ON roof_ops.opening_record(tenant_id,entity_id,kind) WHERE state='accepted';
