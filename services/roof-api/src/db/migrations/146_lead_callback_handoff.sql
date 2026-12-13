ALTER TABLE roof_ops.lead ADD COLUMN pending_callback_owner_id uuid,
  ADD CONSTRAINT lead_callback_recipient FOREIGN KEY(tenant_id,entity_id,pending_callback_owner_id) REFERENCES roof_ops.identity_member(tenant_id,entity_id,id),
  ADD CONSTRAINT lead_callback_pending CHECK(pending_callback_owner_id IS NULL OR (pending_callback_owner_id<>owner_id AND next_action<>'' AND stage_code NOT IN ('won','lost')));
GRANT UPDATE(pending_callback_owner_id) ON roof_ops.lead TO roof_ops_runtime;
