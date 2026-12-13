CREATE UNIQUE INDEX inventory_scan_identity ON roof_ops.inventory_operation_event(tenant_id,entity_id,branch_id,(event#>>'{result,scanKey}'))
  WHERE event->>'action'='replay_field_scan';
