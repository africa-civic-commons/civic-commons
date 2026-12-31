# Build from the repo root: fly deploy (uses fly.toml there).
FROM node:24-slim
RUN corepack enable
WORKDIR /repo
# Dependencies first, so an edit to the source reuses this layer.
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY apps/api/package.json apps/api/
# --ignore-scripts: the root prepare script (lefthook) needs git; esbuild ships prebuilt binaries.
RUN pnpm install --frozen-lockfile --ignore-scripts --filter api
COPY . .
# The copy above changes file dates, which pnpm would otherwise answer with a second install.
RUN pnpm --config.verify-deps-before-run=false --filter api build
WORKDIR /repo/apps/api
ENV NODE_ENV=production PORT=8080
EXPOSE 8080
CMD ["node", "dist/main.js"]
