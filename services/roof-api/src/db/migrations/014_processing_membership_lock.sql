-- Runtime can retain membership row locks without receiving identity mutation privileges.
CREATE FUNCTION roof_ops.lock_processing_member(member_id uuid)
RETURNS SETOF roof_ops.identity_member
LANGUAGE sql VOLATILE SECURITY DEFINER SET search_path = pg_catalog
AS $function$
 SELECT m.* FROM roof_ops.identity_member m
 WHERE m.id=member_id
 AND m.tenant_id=nullif(current_setting('app.tenant_id',true),'')::uuid
 AND m.entity_id=nullif(current_setting('app.entity_id',true),'')::uuid
 AND m.disabled_at IS NULL
 FOR SHARE OF m
$function$;
REVOKE ALL ON FUNCTION roof_ops.lock_processing_member(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION roof_ops.lock_processing_member(uuid) TO roof_ops_runtime;
