# Data is part of the image: run `npm run update:data` before building.
ARG NODE_IMAGE=node:24.22.1-alpine3.24

FROM ${NODE_IMAGE} AS deps
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --no-audit --no-fund

FROM ${NODE_IMAGE}
WORKDIR /app
ENV NODE_ENV=production PORT=4000
COPY package.json ./
COPY --from=deps /app/node_modules ./node_modules
COPY data ./data
COPY src ./src
USER node
EXPOSE 4000
ENTRYPOINT ["node"]
CMD ["src/server.js"]
