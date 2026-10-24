# RoofUs deployment preference

On October 21, 2026, the sponsor instructed: “Also everytime you finish, upload to netlify as ERP.seanharris.net”. Apply this preference to completed phases in this project: finish relevant verification, build and scan the public output, then publish the approved website assets to the existing RoofUs Netlify project with erp.seanharris.net as the requested hostname. Record actual deploy and public checks; do not equate an asset upload with production financial activation.

Existing linked project: roof-seanharris, site 05f3598f-1073-445e-95db-b833721d84b6. It currently uses manual deployment; no Git continuous deployment was connected at the time of this instruction. Preserve existing domain access where possible. .netlify and environment files stay ignored. Upload dist only, never the repository, private rollout evidence, credentials, database dumps, raw analysis or synthetic private fixtures.

The protected operational API and PostgreSQL are currently local. Publishing assets alone does not host those services. Do not expose the PC or upload local authentication/database secrets to make a public site appear functional. A hosted API/database and provider-neutral production identity require a separate deployment contract. Until connected, disclose the website/backend boundary and keep the synthetic sample accounting demo available.

The sponsor confirmed “No hosted API yet — publish the website assets”. The Netlify root therefore redirects to /demo; the local protected workspace routing is unchanged. Verify the actual public demo after deployment rather than claiming the hosted protected API is functional.

This preference authorizes publishing the website after verification. It does not authorize real financial posting, QuickBooks writes, bank/payment operations or external customer/supplier messages.

## Addendum — October 23, 2026

The sponsor authorized hosting the protected API and database on the existing Netcup server and moving `erp.seanharris.net` from Netlify to it, keeping `/demo` served from the same host and Netlify as a fallback. See [HOSTING-H1-CONTRACT.md](HOSTING-H1-CONTRACT.md) and `deploy/DEPLOY.md`. The financial boundary is unchanged: hosting does not authorize production posting, QuickBooks writes, bank/payment operations or external messages.
