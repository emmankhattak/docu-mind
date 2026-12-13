# Deploying DocuMind for free

Frontend on Vercel, API on Render (free web service), database on Neon (free Postgres with pgvector).
No Redis and no separate worker in this setup: when `REDIS_URL` isn't set, the API processes PDFs in a background thread. Locally, `docker compose` still runs the full Celery + Redis version.

## 1. Database: Neon

1. Sign up at neon.com with GitHub. No card needed.
2. Create a project. Pick the region closest to where you'll put Render (e.g. AWS Frankfurt or Singapore).
3. On the dashboard click **Connect**, turn **Connection pooling off**, and copy the connection string. It looks like
   `postgresql://neondb_owner:xxxx@ep-something.eu-central-1.aws.neon.tech/neondb?sslmode=require`

The app creates the pgvector extension and tables itself on first start.

## 2. API: Render

1. Sign up at render.com with GitHub.
2. **New → Web Service**, pick the `emmankhattak/docu-mind` repo.
3. Settings:
   - Root Directory: `documind/backend`
   - Language: Docker
   - Region: same as Neon
   - Instance type: **Free**
   - Health Check Path: `/health`
4. Environment variables:
   ```
   DATABASE_URL = <Neon connection string>
   JWT_SECRET   = <long random string>
   GROQ_API_KEY = <your key>
   CORS_ORIGINS = https://docu-mind-xi.vercel.app
   ```
   Don't add REDIS_URL.
5. Deploy. The first build takes a few minutes. Your API ends up at `https://<name>.onrender.com`. Check `/health`.

## 3. Frontend: Vercel

Project → Settings → Environment Variables:
```
NEXT_PUBLIC_API_URL = https://<name>.onrender.com
```
Then Deployments → ⋯ → Redeploy (Next.js bakes this in at build time).

## 4. Railway

Delete the Railway project so it stops asking for money.

## What to expect on free tiers

- Render puts the API to sleep after 15 minutes with no requests. The next request takes around a minute while it wakes up. If you want it always awake for a demo, a free pinger like cron-job.org hitting `/health` every 10 minutes works; one service running all month fits in Render's 750 free hours.
- Neon pauses the database after 5 minutes idle and wakes in under a second. 1 GB storage, which is plenty for PDFs up to 25 MB each for a portfolio.
- The free Render box has 512 MB RAM and a slice of a CPU. Small papers process in seconds; a big 100-page PDF can take a few minutes.
