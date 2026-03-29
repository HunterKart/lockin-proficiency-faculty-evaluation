# Media Storage & Data Import Guide

This reference explains how we handle uploaded media (profile images today, future assets later) and short‑lived data imports across development and production environments. Use it when configuring new environments or extending the storage/import pipelines.

---

## 1. Profile Image & Media Storage

### Development

- Default behaviour keeps uploads on local disk under `apps/backend/app/static/uploads/profile_images/`.
- Filenames include a hash (`<user-id>-<sha1>.<ext>`) so the frontend gets automatic cache busting without manual query strings.
- Serving happens directly from FastAPI’s static mount (`/static/...`), which is fine for local testing.
- Clean‑up: if you reset the database, delete the directory to avoid orphaned files (`rm -rf apps/backend/app/static/uploads/profile_images/*`).

### Production (Hostinger VPS)

Local VPS storage is limited; user uploads should live in an external object store.

#### Recommended: S3-compatible bucket

- **Cloudflare R2** (preferred): free 10 GB storage + 1 TB egress/month, S3 API compatible, no per-request fees.
- Alternatives: AWS S3, DigitalOcean Spaces, Backblaze B2, MinIO (self-hosted).

#### Implementation outline

1. **Bucket**: create `<org>-profile-images` bucket. Enable public read (or signed access via CDN).
2. **CDN**: optionally front the bucket with Cloudflare or CloudFront for faster delivery and HTTPS.
3. **Env vars** (examples):
   ```env
   STORAGE_PROVIDER=s3
   STORAGE_BUCKET=proficiency-profile-images
   STORAGE_REGION=auto
   STORAGE_BASE_URL=https://cdn.example.com
   STORAGE_ACCESS_KEY=...
   STORAGE_SECRET_KEY=...
   ```
4. **Upload flow**:
   - Backend endpoint issues presigned URL (PUT/POST) for the bucket.
   - Frontend uploads directly to the presigned URL, then persists the final object key or CDN URL.
   - Backend stores only the stable path/URL in the database.
5. **Serving**: build URLs with `STORAGE_BASE_URL` to avoid mixing local and external resources.
6. **Cleanup**: when deleting a profile image, remove it from the bucket using the stored key, then clear the DB column.

#### Local parity

- You can continue using the local filesystem in dev, or run MinIO via Docker Compose to emulate S3 behaviour without cloud credentials.

---

## 2. Short-lived Data Imports

Bulk CSV/Excel imports or other temporary files should not remain on disk once processed.

### Recommended pattern

1. **Upload handling**: accept files via API and immediately store them in a temporary location:
   - Local dev: `apps/backend/app/static/tmp/imports/<request-id>/...`
   - Production: use the same object store but a `tmp/` prefix or presigned upload that expires quickly.
2. **Processing**:
   - Kick off an async/background task (Celery/RQ) that reads the file, validates, and persists data.
   - On success (or failure), delete the file and its folder.
   - Log the import (file name, user, request id) to trace audits.
3. **Timeout cleanup**:
   - Schedule a periodic job (cron/task) that removes any leftover files older than N minutes.
   - For object storage, use lifecycle policies (`tmp/` prefix auto-deletes after 24 h).
4. **Security**:
   - Validate file types/content before processing.
   - Never expose the temporary URL publicly.
   - Ensure permissions restrict uploads to authenticated/authorized users.

### Suggested env variables

```env
IMPORT_STORAGE_PROVIDER=s3          # or local
IMPORT_TMP_PREFIX=tmp/imports
IMPORT_LIFETIME_SECONDS=3600        # after processing, delete within an hour
```

---

## 3. Checklist for New Environments

| Area | Development | Production |
|------|-------------|------------|
| Profile image uploads | Local filesystem (`/static/uploads`) | External object store (Cloudflare R2/S3), presigned uploads |
| Import files | Local temp folder | Same object store in `tmp/` prefix with lifecycle policy |
| Cleanup | Manual (`rm -rf`) or helper script | Automated task (cron/RQ) + object store lifecycle |
| URL config | `http://localhost:8000/static/...` | `https://cdn.example.com/...` |
| Secrets | `.env` with minimal keys | `.env`/Hostinger secrets for access key, secret, bucket, base URL |

---

## 4. Next Steps & References

- Implement S3 presigned helper service in the backend (`boto3` or `aioboto3` for Cloudflare/AWS).
- Add lifecycle policy for the `tmp/` prefix in the chosen object store.
- Update the frontend upload code to use the presigned endpoint when `STORAGE_PROVIDER !== 'local'`.
- Extend monitoring/alerts for failed uploads and cleanup jobs.

> Keep this document in sync with infrastructure changes. When you add a new storage provider or import pipeline, update the relevant sections so the next developer knows the expectations for both development and production.

