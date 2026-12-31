# The hosted server (src/http.js). The local one runs from a clone: see README.md.
FROM node:24-alpine
WORKDIR /app
ENV NODE_ENV=production HOST=0.0.0.0 PORT=8090
COPY package.json package-lock.json ./
COPY vendor vendor
RUN npm ci --omit=dev && npm cache clean --force
COPY guides guides
COPY samples samples
COPY src src
USER node
EXPOSE 8090
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s CMD wget -qO /dev/null http://127.0.0.1:8090/healthz || exit 1
CMD ["node", "src/http.js"]
