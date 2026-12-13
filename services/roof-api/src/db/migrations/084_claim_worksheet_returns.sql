ALTER TABLE roof_ops.claim_variance_worksheet DROP CONSTRAINT claim_variance_worksheet_check1,
  ADD CONSTRAINT claim_variance_worksheet_event_check CHECK (
    event ?& ARRAY['claimId','jobId','branchId','revision','previousSha256','id','actor','createdAt','preparedBy','status','carrier','contractor','lines','differenceCents','carrierSubtotalCents','contractorSubtotalCents']
    AND event->>'status' IN ('prepared','approved','returned') AND event->>'id'=id::text AND event->>'actor'=actor::text
    AND event->>'claimId'=claim_id::text AND event->>'jobId'=job_id::text AND event->>'branchId'=branch_id::text
    AND (event->>'revision')::integer=revision AND (event->>'previousSha256') IS NOT DISTINCT FROM previous_sha256
    AND event#>>'{carrier,sha256}'=carrier_sha256 AND event#>>'{contractor,sha256}'=contractor_sha256
    AND (event->>'status'<>'returned' OR (jsonb_typeof(event->'returnReason')='string' AND event ? 'returnReason' AND length(btrim(event->>'returnReason')) BETWEEN 1 AND 500))
  );
