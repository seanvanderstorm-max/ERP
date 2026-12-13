# RoofUs hosting

Use [the handoff guide](../MODEL-HANDOFF-START-HERE.md) to run locally. The Windows launcher uses compose.local.yaml. Keep local.env and company.json private.

The existing protected site runs on a separate Docker Compose host. Its stack uses Caddy, Dex, the Node service and PostgreSQL. The application binds loopback within the shared network namespace. Netlify serves static assets only and cannot provide the protected API.

Remote operations are separate from local setup. The authorized operator supplies ROOF_DEPLOY_HOST and ROOF_DEPLOY_KEY privately, verifies the destination and release checkpoint, and follows the site-specific backup, staging, migration and rollback procedures. The repository contains no server credentials or operating data. Do not run first-time bootstrap against an existing instance.

After an approved deployment verify /health, /ready, the expected release identifier and authenticated sign-in. A healthy service alone does not authorize real-data use or financial cutover.
