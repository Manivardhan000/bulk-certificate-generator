# Certify — React frontend

This folder contains the React + Vite frontend for the existing Bulk Certificate Generator FastAPI project.

## 1. Run locally

From the repository root:

```powershell
cd frontend
npm install
Copy-Item .env.example .env.local
npm run dev
```

Open the Vite URL shown in the terminal (normally http://localhost:5173).

The FastAPI backend must also be running at http://localhost:8000. In the backend `.env`, allow the Vite origin:

```env
CORS_ORIGINS=http://localhost:5173
```

If you need more than one origin, separate them with commas:

```env
CORS_ORIGINS=http://localhost:5173,https://your-frontend.vercel.app
```

## 2. Frontend environment

`frontend/.env.local`:

```env
VITE_API_URL=http://localhost:8000
```

For production, set `VITE_API_URL` in the Vercel project's Environment Variables to the deployed FastAPI base URL, for example `https://your-api.onrender.com`. Do not add a trailing slash.

Vite variables prefixed with `VITE_` are public browser values. Never put passwords, database URLs with credentials, or private keys in them.

## 3. API endpoints used

- `GET /health`
- `POST /api/jobs`
- `GET /api/jobs/{job_id}`
- `GET /api/jobs/{job_id}/certificates`
- `GET /api/certificates/{certificate_id}`

The frontend uses the request and response fields defined by the current FastAPI backend. Batch history is stored locally in the browser because the current backend does not expose a list-all-jobs endpoint.

## 4. Build

```powershell
npm run build
```

Vite writes production files to `frontend/dist`.

## 5. Deploy frontend to Vercel

1. Push the repository to GitHub.
2. In Vercel, import `Manivardhan000/bulk-certificate-generator`.
3. Set Root Directory to `frontend`.
4. Framework preset: Vite.
5. Add Environment Variable:
   - Name: `VITE_API_URL`
   - Value: your deployed FastAPI URL
6. Deploy.

`vercel.json` is included for client-side route fallback.

## 6. Deploy backend

The repository already contains a Dockerfile. Deploy the repository as a Docker web service on a platform that supports persistent disks and a PostgreSQL database.

Set backend environment variables:

```env
ENVIRONMENT=production
DATABASE_URL=postgresql+psycopg://USER:PASSWORD@HOST:5432/DATABASE
STORAGE_DIR=generated
CORS_ORIGINS=https://YOUR-FRONTEND.vercel.app
```

Mount persistent storage at `/app/generated`, because generated PDF files must remain available after a restart or redeploy. Use a managed PostgreSQL database for production. Do not use the sample database password from `docker-compose.yml` in a public deployment.

After deployment, check:

- `https://YOUR-API/health`
- `https://YOUR-API/docs`

Then update Vercel's `VITE_API_URL` and redeploy the frontend.

## Notes

- The Templates page is a preview of the backend's current predefined PDF template. The current backend does not expose template editing or template selection endpoints.
- The History page shows jobs saved in this browser. The backend currently has no endpoint to list all jobs across users/devices.
- Download links are only shown for recipients whose backend status is `SUCCESS`.
- If a deployed backend restarts without persistent storage, generated PDFs may be lost. Configure a persistent disk before using the service for real certificates.
