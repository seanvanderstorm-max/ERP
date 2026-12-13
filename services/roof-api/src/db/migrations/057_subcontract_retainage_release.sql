ALTER TABLE roof_ops.disbursement_record
  DROP CONSTRAINT disbursement_record_kind_check,
  ADD CONSTRAINT disbursement_record_kind_check
    CHECK (kind IN ('policy', 'payment', 'application', 'retainage_release'));

CREATE UNIQUE INDEX disbursement_retainage_release_reference
  ON roof_ops.disbursement_record (tenant_id, entity_id, (data->>'billId'), (data->>'reference'))
  WHERE kind = 'retainage_release' AND state <> 'voided';
