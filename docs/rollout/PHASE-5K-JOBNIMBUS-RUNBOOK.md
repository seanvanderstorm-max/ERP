# Phase 5K — JobNimbus read-only extraction (runbook)

The extractor reads your own JobNimbus account through its API and saves an exact copy **only on your laptop**, under `.private\jobnimbus\runs\`. It sends GET requests only, so nothing in JobNimbus is changed. Your API key stays in one private file on your laptop: it is not committed to GitHub, not uploaded by the deploy, and not shown to Claude.

## One-time: create a read-only API key in JobNimbus

1. Sign in to JobNimbus as an administrator in your browser.
2. Open **Settings**, then the **API** section, and create a new API key. API access requires a plan that includes it.
3. If JobNimbus asks for an access profile, choose (or create) one that can **view** contacts, jobs, tasks, activities, files, estimates, invoices, payments, budgets and products, and cannot edit or delete. A view-only profile limits what the key can do even if it leaks.
4. Copy the key.

If those screens look different, tell Claude what you see. The key-creation steps were not confirmed against JobNimbus's current help page.

## One-time: save the key on your laptop

1. Open `Documents\ChatGPT\Project Breakdown\.private\jobnimbus\` in File Explorer.
2. Double-click `api-key.txt`, which opens in Notepad.
3. Paste the key as one line, with nothing else in the file. Save and close.

Do not paste the key into chat, email or any other file.

## Run it

1. Open `Documents\ChatGPT\Project Breakdown\tools\`.
2. Double-click **Extract JobNimbus**. A black window lists each area as it finishes.
3. When it says `Run state: COMPLETE` or `INCOMPLETE`, press any key to close it.

If the run is incomplete, the window prints a `--resume <run-id>` line. Running again with that resumes from the saved pages and does not download them twice.

## What you get

`.private\jobnimbus\runs\<run-id>\` holds:
- `pages\` — every raw API response, byte for byte.
- `records\<area>.jsonl` — one line per record, with its JobNimbus ID and a fingerprint.
- `manifest.jsonl` — every request, with its status and SHA-256.
- `inventory.md` / `inventory.json` — one row per area with a status:

| Status | Meaning |
|---|---|
| complete | every page read and the record count agrees with JobNimbus |
| zero_records | readable, but the area is empty |
| permission_blocked / unauthorized | the key cannot read this area |
| not_available | this account does not have that area |
| partial_offset_window | more than 10,000 records; only the first 10,000 were read |
| count_mismatch | the records read differ from the count JobNimbus reported |

"Zero records" and "could not read" are never shown as the same thing.

## Known limits of this first extractor

- Only endpoints confirmed by two independent open-source connectors are read: contacts, jobs, tasks, activities, files (metadata), estimates, invoices, payments, budgets, products, users and account settings. No other endpoint is guessed or probed.
- File and photo **bytes** are not downloaded, because no download endpoint has been verified. The file list (metadata) is saved.
- Areas with more than 10,000 records are marked partial. Reading past that needs a documented filter, which comes in a later step.
- Nothing is imported into RoofUs. The next phase analyzes the saved copy, covering counts, duplicates and money control totals.
