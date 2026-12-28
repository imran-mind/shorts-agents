# Shorts Agent: one image for the API, the 30-min tick and the video engine (E15). The web server (Caddy) is a
# separate small image built from the `web` stage. Secrets never go in the image: the VM passes backend/.env at run.
# Build: docker build -t shorts .            (the app)   ·   docker build --target web -t shorts-web .   (Caddy + frontend)

# ---------- 1. Node packages and the frontend build ----------
FROM node:22-bookworm AS build
WORKDIR /app
COPY package.json package-lock.json ./
COPY backend/package.json backend/package.json
COPY frontend/package.json frontend/package.json
RUN npm ci --no-audit --no-fund
COPY backend/video/package.json backend/video/package-lock.json backend/video/
RUN cd backend/video && npm ci --no-audit --no-fund
COPY . .
RUN cd frontend && npx vite build

# ---------- 2. The web server: HTTPS, the dashboard's files, /api and /media to the API ----------
FROM caddy:2 AS web
COPY deploy/Caddyfile /etc/caddy/Caddyfile
COPY --from=build /app/frontend/dist /srv

# ---------- 3. The app: Node 22 + Chrome for Remotion + Kokoro (Python) + the Claude Code CLI ----------
FROM node:22-bookworm AS app
ENV DEBIAN_FRONTEND=noninteractive
# Chrome Headless Shell's libraries (Remotion), fonts, espeak-ng + Python for Kokoro, ffmpeg for checks.
RUN apt-get update && apt-get install -y --no-install-recommends \
      libnss3 libdbus-1-3 libatk1.0-0 libatk-bridge2.0-0 libgbm1 libasound2 libxrandr2 libxkbcommon0 libxfixes3 \
      libxcomposite1 libxdamage1 libpango-1.0-0 libcairo2 libcups2 libdrm2 libxshmfence1 \
      fonts-noto-core fonts-noto-cjk fonts-noto-color-emoji fonts-dejavu-core \
      espeak-ng python3 python3-venv python3-pip ffmpeg ca-certificates curl tini \
    && rm -rf /var/lib/apt/lists/*
# Claude Code CLI: every agent calls `claude -p`; ANTHROPIC_API_KEY (from .env) pays for it.
RUN npm install -g @anthropic-ai/claude-code --no-audit --no-fund
WORKDIR /app
COPY --from=build --chown=node:node /app /app
# Kokoro in a venv where the backend looks for it (backend/video/tts/.venv), CPU-only torch. torch is pinned: 2.16 dropped
# torch.jit.script, which curated-transformers (Kokoro's English text step) still uses.
RUN python3 -m venv backend/video/tts/.venv \
    && backend/video/tts/.venv/bin/pip install --no-cache-dir torch==2.15.0 --index-url https://download.pytorch.org/whl/cpu --extra-index-url https://pypi.org/simple \
    && backend/video/tts/.venv/bin/pip install --no-cache-dir "kokoro>=0.9.4" soundfile "misaki[en]" \
    && chown -R node:node backend/video/tts/.venv
USER node
ENV HOME=/home/node HF_HOME=/home/node/.cache/huggingface
# The browser Remotion renders with, and Kokoro's model and default voice, are fetched now (not on the first video).
RUN cd backend/video && npx remotion browser ensure
RUN backend/video/tts/.venv/bin/python -c "from kokoro import KPipeline; p = KPipeline(lang_code='a'); list(p('Ready.', voice='af_heart'))"
WORKDIR /app/backend
ENV NODE_ENV=production NO_OPEN=1
ENTRYPOINT ["/usr/bin/tini", "--"]
CMD ["node", "--import", "tsx", "src/cli.ts", "dashboard"]
