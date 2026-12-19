FROM node:22-bookworm-slim
WORKDIR /app
COPY --chown=node:node googleCalendar.mjs normalize.mjs runner.mjs host.mjs ./
USER node
ENV NODE_ENV=production
CMD ["node", "host.mjs"]
