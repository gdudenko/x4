# Build the static site, then serve it with nginx.
# syntax=docker/dockerfile:1

FROM node:24-alpine AS build
WORKDIR /app
ENV CI=true \
	NG_CLI_ANALYTICS=false

# dependencies first, so changing the source reuses this layer
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund

COPY . .
# ng build plus the llms.txt, markdown and JSON export
RUN npm run build

FROM nginx:stable-alpine
COPY serve/nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/dist/x4-new /usr/share/nginx/html
EXPOSE 80
