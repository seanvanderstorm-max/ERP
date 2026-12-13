/** Shared projection for both paginated lead lists. Revision snapshots retain the original lead fields. */
export const leadListColumns=`l.*,to_char(l.due_date,'YYYY-MM-DD') AS due_date,(
  SELECT min(a.created_at) FROM roof_ops.lead_activity a
  WHERE a.tenant_id=l.tenant_id AND a.entity_id=l.entity_id AND a.lead_id=l.id AND a.contact_outcome IS NOT NULL
    AND NOT EXISTS(SELECT 1 FROM roof_ops.lead_activity x WHERE x.tenant_id=a.tenant_id AND x.entity_id=a.entity_id AND x.corrects_contact_id=a.id)
) AS first_recorded_contact_at`;
