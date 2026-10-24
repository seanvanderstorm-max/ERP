-- Private backend identity tables. No browser/query endpoint exposes these tables.
-- Membership writes require the operator role, never the application runtime.
CREATE TABLE roof_ops.identity_member (
  id uuid PRIMARY KEY,
  issuer text NOT NULL CHECK(length(issuer) BETWEEN 1 AND 2048),
  provider_subject text NOT NULL CHECK(length(provider_subject) BETWEEN 1 AND 200),
  tenant_id uuid NOT NULL, entity_id uuid NOT NULL,
  branch_ids uuid[] NOT NULL CHECK(cardinality(branch_ids)>0),
  grants text[] NOT NULL, disabled_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  UNIQUE(issuer,provider_subject),
  FOREIGN KEY(tenant_id,entity_id) REFERENCES roof_ops.legal_entity(tenant_id,id)
);
CREATE TABLE roof_ops.identity_login (
  token_hash text PRIMARY KEY, state text NOT NULL, nonce text NOT NULL, verifier text NOT NULL,
  expires_at timestamptz NOT NULL DEFAULT clock_timestamp()+interval '5 minutes'
);
CREATE INDEX identity_login_expiry ON roof_ops.identity_login(expires_at);
CREATE TABLE roof_ops.identity_session (
  token_hash text PRIMARY KEY, member_id uuid NOT NULL REFERENCES roof_ops.identity_member(id),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  expires_at timestamptz NOT NULL DEFAULT clock_timestamp()+interval '8 hours',
  last_seen_at timestamptz NOT NULL DEFAULT clock_timestamp(), revoked_at timestamptz
);
CREATE INDEX identity_session_member ON roof_ops.identity_session(member_id);
CREATE INDEX identity_session_expiry ON roof_ops.identity_session(expires_at);
CREATE TABLE roof_ops.identity_audit (
  id uuid PRIMARY KEY, member_id uuid REFERENCES roof_ops.identity_member(id),
  action text NOT NULL CHECK(action IN('membership.provision','login','logout')),
  actor text NOT NULL, reason text NOT NULL, created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
REVOKE ALL ON roof_ops.identity_member,roof_ops.identity_login,roof_ops.identity_session,roof_ops.identity_audit FROM PUBLIC;
GRANT SELECT ON roof_ops.identity_member TO roof_ops_runtime;
GRANT SELECT,INSERT,UPDATE,DELETE ON roof_ops.identity_login,roof_ops.identity_session TO roof_ops_runtime;
GRANT INSERT ON roof_ops.identity_audit TO roof_ops_runtime;
