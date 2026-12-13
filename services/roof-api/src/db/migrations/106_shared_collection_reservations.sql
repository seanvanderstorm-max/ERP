ALTER TABLE roof_ops.collection_application_reservation
  ALTER COLUMN depreciation_event_id DROP NOT NULL,
  ADD COLUMN promise_event_id uuid,
  ADD CONSTRAINT collection_reservation_parent_check
    CHECK (num_nonnulls(depreciation_event_id,promise_event_id)=1 AND id=coalesce(depreciation_event_id,promise_event_id)),
  ADD CONSTRAINT collection_reservation_promise_fk FOREIGN KEY (tenant_id,entity_id,promise_event_id)
    REFERENCES roof_ops.collection_promise_event(tenant_id,entity_id,id);
