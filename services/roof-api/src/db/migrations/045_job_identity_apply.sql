-- Applying a reviewed request remains subject to the ordinary job guards.
ALTER TABLE roof_ops.job_identity_request DROP CONSTRAINT job_identity_request_state_check;
ALTER TABLE roof_ops.job_identity_request ADD CONSTRAINT job_identity_request_state_check
 CHECK(state IN ('draft','in_review','reviewed','rejected','withdrawn','applied'));
ALTER TABLE roof_ops.job_identity_request ADD CONSTRAINT job_identity_request_applied_review_check
 CHECK(state <> 'applied' OR (reviewed_by IS NOT NULL AND reviewed_by <> prepared_by AND review_notes IS NOT NULL AND length(btrim(review_notes))>0));
ALTER TABLE roof_ops.job_identity_request_version DROP CONSTRAINT job_identity_request_version_action_check;
ALTER TABLE roof_ops.job_identity_request_version ADD CONSTRAINT job_identity_request_version_action_check
 CHECK(action IN ('create','submit','review','reject','withdraw','apply'));
