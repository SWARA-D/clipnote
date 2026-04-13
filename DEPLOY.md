# ClipNote — Deployment Guide

## Local network (iPad / phone / any device on your WiFi)

Access ClipNote from any device on the same WiFi as your dev machine.

### One-time setup

1. **Find your machine's local IP** (run in PowerShell or CMD):
   ```
   ipconfig
   ```
   Look for the **Wi-Fi** adapter → **IPv4 Address** (e.g. `192.168.40.77`).

2. **Update `.env.local`** in `clipnote-frontend/`:
   ```env
   NEXT_PUBLIC_API_URL=http://<your-local-ip>:8000/api/v1
   ```

3. The `dev` script already binds to `0.0.0.0` so all devices on the network can reach it.

### Start the stack

```bash
# Terminal 1 — backend
cd clipnote-backend
docker compose up -d

# Terminal 2 — frontend
cd clipnote-frontend
npm run dev
```

Open on iPad: `http://<your-local-ip>:3000`

> **Note:** Your local IP can change when you reconnect to WiFi. Re-run `ipconfig` if the iPad can't connect and update `.env.local` if it changed.

---

## Production — Free hosting (Vercel + Oracle Cloud + Cloudflare R2)

| Piece | Platform | URL | Cost |
|---|---|---|---|
| Frontend | Vercel | `your-app.vercel.app` | Free |
| Backend (API + workers + DB + Redis) | Oracle Cloud Free Tier VM | `<ip>.sslip.io` | Free |
| File storage | Cloudflare R2 | — | Free (up to 10 GB) |

---

### Step 1 — Cloudflare R2 (file storage)

1. Sign up at [dash.cloudflare.com](https://dash.cloudflare.com)
2. Go to **R2 → Create bucket** — name it `clipnote-media`
3. Go to **R2 → Manage R2 API Tokens → Create Token**
   - Permission: **Object Read & Write** on `clipnote-media`
4. Save these three values:
   - **Account ID** (top-right of the R2 page)
   - **Access Key ID**
   - **Secret Access Key**

R2's S3-compatible endpoint: `https://<account-id>.r2.cloudflarestorage.com`

---

### Step 2 — Oracle Cloud Free Tier VM

1. Sign up at [cloud.oracle.com](https://cloud.oracle.com)
   - Requires a credit card for identity verification — you will **not** be charged
2. **Create → Compute → Instance**
   - Name: `clipnote`
   - Image: **Ubuntu 22.04**
   - Shape: click **Change Shape → Ampere (ARM) → VM.Standard.A1.Flex**
     → set **4 OCPUs** and **24 GB RAM** (both are within the free tier)
   - Under **SSH Keys**: Generate a key pair and download both files
3. Once the instance is running, note the **Public IP address**
4. **Open firewall ports** — go to the instance → Subnet → Default Security List → Add Ingress Rules:
   - Source CIDR: `0.0.0.0/0`, Protocol: TCP, Port: **22**
   - Source CIDR: `0.0.0.0/0`, Protocol: TCP, Port: **80**
   - Source CIDR: `0.0.0.0/0`, Protocol: TCP, Port: **443**

---

### Step 3 — Server setup

SSH into the VM:
```bash
ssh -i ~/Downloads/your-key.key ubuntu@<your-oracle-ip>
```

Install Docker and tools:
```bash
curl -fsSL https://get.docker.com | sh
sudo usermod -aG docker ubuntu
newgrp docker

sudo apt-get update && sudo apt-get install -y \
  docker-compose-plugin nginx certbot python3-certbot-nginx iptables-persistent

# Open ports in Ubuntu's own firewall (Oracle has two layers)
sudo iptables -I INPUT 6 -m state --state NEW -p tcp --dport 80 -j ACCEPT
sudo iptables -I INPUT 6 -m state --state NEW -p tcp --dport 443 -j ACCEPT
sudo netfilter-persistent save
```

---

### Step 4 — Clone and configure the backend

```bash
git clone <your-repo-url>
cd clipnote/clipnote-backend

cp .env.example .env
nano .env
```

Fill in these values (leave everything else unchanged):

```env
APP_ENV=production
APP_SECRET_KEY=<generate: python3 -c "import secrets; print(secrets.token_hex(32))">
JWT_SECRET_KEY=<generate again — must be different>

# Cloudflare R2
S3_ENDPOINT_URL=https://<your-cloudflare-account-id>.r2.cloudflarestorage.com
S3_ACCESS_KEY_ID=<r2-access-key>
S3_SECRET_ACCESS_KEY=<r2-secret>
S3_BUCKET_NAME=clipnote-media

# These point at the local Docker containers — leave as-is
DATABASE_URL=postgresql+asyncpg://clipnote:clipnote@db:5432/clipnote
CELERY_BROKER_URL=redis://redis:6379/0
CELERY_RESULT_BACKEND=redis://redis:6379/1
```

Start the stack:
```bash
docker compose up -d --build

# Wait ~30 seconds, then run migrations (first time only)
docker compose exec api alembic revision --autogenerate -m "initial"
docker compose exec api alembic upgrade head

# Verify
curl http://localhost:8000/health
# → {"status":"ok","env":"production"}
```

---

### Step 5 — HTTPS with sslip.io (no domain needed)

`sslip.io` is a free DNS service that automatically maps any IP to a hostname.
Your Oracle IP `141.145.220.100` becomes `141-145-220-100.sslip.io` — replace dots with dashes.

Create the Nginx config (replace the hostname with your own IP-based one):
```bash
sudo nano /etc/nginx/sites-available/clipnote
```

```nginx
server {
    server_name 141-145-220-100.sslip.io;

    location / {
        proxy_pass         http://localhost:8000;
        proxy_set_header   Host $host;
        proxy_set_header   X-Real-IP $remote_addr;
        proxy_set_header   X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header   X-Forwarded-Proto $scheme;
        client_max_body_size 500M;
        proxy_read_timeout 300s;
    }
}
```

```bash
sudo ln -s /etc/nginx/sites-available/clipnote /etc/nginx/sites-enabled/
sudo nginx -t && sudo systemctl reload nginx

# Get a free HTTPS cert (auto-renews every 90 days)
sudo certbot --nginx -d 141-145-220-100.sslip.io

# Test
curl https://141-145-220-100.sslip.io/health
```

---

### Step 6 — Deploy frontend to Vercel

On your **local machine**, inside `clipnote-frontend/`:

```bash
npm i -g vercel
vercel
```

Answer the prompts:
- Set up and deploy? → **Y**
- Which scope? → your personal account
- Link to existing project? → **N**
- Project name? → `clipnote`
- Directory? → `./`
- Override settings? → **N**

Add the environment variable:
```bash
vercel env add NEXT_PUBLIC_API_URL production
# Value: https://141-145-220-100.sslip.io/api/v1

# Deploy to production
vercel --prod
```

Vercel prints your URL: `https://clipnote-xxxx.vercel.app`

---

### Redeploying after code changes

**Backend** (on the Oracle VM):
```bash
git pull
docker compose up -d --build api worker-media worker-exports
```

**Frontend** (local machine):
```bash
vercel --prod
```

---

### Troubleshooting

```bash
# On Oracle VM
docker compose logs -f api            # API errors
docker compose logs -f worker-media   # FFmpeg / frame extraction errors
docker compose logs -f worker-exports # Export errors
sudo nginx -t                          # Nginx config syntax check
sudo journalctl -u nginx -f           # Nginx runtime errors
```
