ALTER TABLE roof_ops.inventory_operation_event ADD COLUMN entry_sequence bigint GENERATED ALWAYS AS IDENTITY;
CREATE UNIQUE INDEX inventory_event_entry_sequence ON roof_ops.inventory_operation_event(entry_sequence);
CREATE INDEX inventory_stock_effect_order ON roof_ops.inventory_operation_event(tenant_id,entity_id,branch_id,stock_id,(event#>>'{result,effect,date}'),entry_sequence) WHERE event#>'{result,effect}' IS NOT NULL;
GRANT USAGE ON SEQUENCE roof_ops.inventory_operation_event_entry_sequence_seq TO roof_ops_runtime;
