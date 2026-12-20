# Deploying CapCut Web Studio to the Public Internet

CapCut Web Studio is a self-contained, zero-registration video editor. Each browser visitor automatically receives an isolated UUID workspace (`X-Workspace-Id`), keeping projects, uploaded media, TTS audio, and rendered exports separated under `DATA_DIR/workspaces/<workspaceId>/`.

---

## Option 1: Docker Compose on Any VPS (Ubuntu / Debian)

### 1. Copy `D:\Capcut` to your VPS and start the container
```bash
cp .env.example .env
# Optional: restrict ALLOWED_ORIGIN to your domain, e.g. https://studio.yourdomain.com
docker compose up -d --build
```

Verify the server is healthy:
```bash
curl http://127.0.0.1:4177/api/health
```

### 2. Add HTTPS Reverse Proxy (Caddy — recommended)
Install Caddy and configure `/etc/caddy/Caddyfile`:
```caddy
studio.yourdomain.com {
    request_body {
        max_size 512MB
    }
    reverse_proxy 127.0.0.1:4177
}
```
Reload Caddy:
```bash
sudo systemctl reload caddy
```

### 3. Alternative HTTPS Reverse Proxy (Nginx)
```nginx
server {
    listen 80;
    server_name studio.yourdomain.com;
    client_max_body_size 512M;

    location / {
        proxy_pass http://127.0.0.1:4177;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_read_timeout 300s;
        proxy_send_timeout 300s;
    }
}
```
Enable TLS with Certbot:
```bash
sudo certbot --nginx -d studio.yourdomain.com
```

---

## Option 2: Render Free (`*.onrender.com`)

Render Free supports Docker web services out of the box using the included [`render.yaml`](./render.yaml) Blueprint.

### Option 2A: Deploy via Blueprint (`render.yaml`)
1. Push `D:\Capcut` to a GitHub/GitLab repository (`.gitignore` already excludes `node_modules/`, `data/`, `quarantine/`, `repos/`, `app/dist/`, and `.test-tmp/`).
2. In the Render Dashboard, choose **New + -> Blueprint** and select your repository.
3. Render automatically reads `render.yaml`, builds the `Dockerfile`, and deploys `capcut-web-studio` on the **Free** plan with `/api/health` health checks.

### Option 2B: Manual Docker Web Service on Render
1. Create a **New Web Service** from your repository and select **Runtime: Docker**, **Instance Type: Free**.
2. Set **Health Check Path** to `/api/health`.
3. Configure the Render Free-tuned environment variables:
   - `NODE_ENV=production`
   - `HOST=0.0.0.0`
   - `PORT=10000`
   - `DATA_DIR=/tmp/capcut-data`
   - `ALLOWED_ORIGIN=*`
   - `MAX_UPLOAD_MB=128`
   - `MAX_CONCURRENT_EXPORTS=1`
   - `MAX_QUEUED_EXPORTS=3`
   - `EXPORT_TTL_HOURS=0` (`0` / `infinite` = keep exports permanently without TTL auto-purge)
   - `FFMPEG_THREADS=2` (optional; `server.mjs` defaults to `2` threads and `-preset veryfast` whenever `MAX_CONCURRENT_EXPORTS <= 1`)

### Render Free Runtime Notes
- **512 MB RAM guardrails:** `MAX_CONCURRENT_EXPORTS=1`, `FFMPEG_THREADS=2`, and `-preset veryfast` prevent libx264 H.264 transcoding from exhausting Render Free's 512 MB memory limit.
- **Persistent Cloud Storage (100% durable on Free Tier):** Render Free's `/tmp/capcut-data` resets on deploys/restarts. To make projects, uploaded media, and exported videos survive indefinitely across deploys and browser cache clears, set these environment variables in **Render Dashboard → Environment**:
  1. **PostgreSQL (Metadata & Projects JSON — e.g. Neon Free / Supabase Free):**
     - `DATABASE_URL=postgresql://user:pass@ep-xxx.aws.neon.tech/neondb?sslmode=require`
  2. **Object Storage (Media & Exports — e.g. Cloudflare R2 Free 10 GB / AWS S3):**
     - `S3_BUCKET=<your-bucket-name>`
     - `S3_ENDPOINT=https://<ACCOUNT_ID>.r2.cloudflarestorage.com` *(for Cloudflare R2; omit for standard AWS S3)*
     - `S3_REGION=auto`
     - `S3_ACCESS_KEY_ID=<your-access-key>`
     - `S3_SECRET_ACCESS_KEY=<your-secret-key>`
  - When enabled, `/api/health` reports `storage.persistent: true` (`metadata: "postgres"`, `objects: "s3"`), and local `/tmp` staging files are automatically deleted immediately after uploading to R2/S3.
- **Automatic browser backup:** Regardless of server storage, CapCut Web Studio saves a local copy in browser `IndexedDB` (`capcut_local_studio`) and supports `.capcut.json` import/export.

---

## Option 3: Other PaaS Deployment (Railway / Fly.io)

1. Push the contents of `D:\Capcut` (`.gitignore` excludes `node_modules`, `data`, `.pnpm-store`, `repos`, `quarantine`, `app/dist`) to your Git repository or deploy directly via CLI (`railway up` / `fly launch`).
2. Select **Dockerfile** build mode.
3. Attach a persistent volume mounted at `/app/data` so user workspaces survive restarts.
4. Set environment variables:
   - `HOST=0.0.0.0`
   - `PORT=4177` (or let the platform inject `PORT`)
   - `DATA_DIR=/app/data`
   - `MAX_CONCURRENT_EXPORTS=2`
   - `EXPORT_TTL_HOURS=0`
5. Configure health check path: `/api/health`.

---

## Environment Variables Reference

| Variable | Default | Purpose |
|---|---|---|
| `HOST` | `127.0.0.1` (`0.0.0.0` in Docker) | Bind interface |
| `PORT` | `4177` | Listening HTTP port |
| `DATA_DIR` | `./data` (`/app/data` in Docker) | Root storage for workspaces, media, and exports |
| `ALLOWED_ORIGIN` | `*` | CORS `Access-Control-Allow-Origin` header |
| `MAX_UPLOAD_MB` | `512` | Max upload / render body size in MB |
| `MAX_CONCURRENT_EXPORTS` | `2` | Max simultaneous FFmpeg transcodes |
| `MAX_QUEUED_EXPORTS` | `4` | Max waiting export requests before returning `503` |
| `EXPORT_TTL_HOURS` | `0` | Auto-purge rendered files older than N hours (`0` / `infinite` disables auto-purge) |
| `FFMPEG_THREADS` | `2` (when `MAX_CONCURRENT_EXPORTS <= 1`, else `4`) | Worker thread cap passed to `ffmpeg -threads` |
| `FFMPEG_PRESET` | `veryfast` (when `MAX_CONCURRENT_EXPORTS <= 1`, else `fast`) | `libx264` encoding preset for MP4/MOV exports |
