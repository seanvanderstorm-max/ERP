CREATE FUNCTION roof_ops.lock_billing_branch(p_branch uuid) RETURNS TABLE(id uuid)
LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog SET row_security=on AS $$
 SELECT b.id FROM roof_ops.branch b
 WHERE b.id=p_branch AND b.tenant_id=nullif(current_setting('app.tenant_id',true),'')::uuid
 AND b.entity_id=nullif(current_setting('app.entity_id',true),'')::uuid AND b.disabled_at IS NULL
 FOR SHARE OF b
$$;
REVOKE ALL ON FUNCTION roof_ops.lock_billing_branch(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION roof_ops.lock_billing_branch(uuid) TO roof_ops_runtime;
