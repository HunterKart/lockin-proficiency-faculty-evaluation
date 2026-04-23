FROM node:24.12.0 AS build
WORKDIR /app
ARG VITE_API_BASE_URL
ARG VITE_APP_NAME
ARG VITE_ENABLE_QUERY_DEVTOOLS
ARG VITE_ENABLE_ROUTER_DEVTOOLS
ARG VITE_SHOW_LOCKOUT_ALERT
ARG VITE_SUPER_ADMIN_NOTIFICATION_POLL
ARG VITE_TURNSTILE_SITE_KEY
ENV \
    VITE_API_BASE_URL=${VITE_API_BASE_URL} \
    VITE_APP_NAME=${VITE_APP_NAME} \
    VITE_ENABLE_QUERY_DEVTOOLS=${VITE_ENABLE_QUERY_DEVTOOLS} \
    VITE_ENABLE_ROUTER_DEVTOOLS=${VITE_ENABLE_ROUTER_DEVTOOLS} \
    VITE_SHOW_LOCKOUT_ALERT=${VITE_SHOW_LOCKOUT_ALERT} \
    VITE_SUPER_ADMIN_NOTIFICATION_POLL=${VITE_SUPER_ADMIN_NOTIFICATION_POLL} \
    VITE_TURNSTILE_SITE_KEY=${VITE_TURNSTILE_SITE_KEY}
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
RUN npm run build

FROM nginx:1.27-alpine AS runtime
WORKDIR /usr/share/nginx/html
COPY --from=build /app/dist ./
RUN <<'NGINX_CONF' cat >/etc/nginx/conf.d/default.conf
server {
    listen 80;
    listen [::]:80;
    server_name _;
    root /usr/share/nginx/html;

    include /etc/nginx/mime.types;
    default_type application/octet-stream;

    location = /healthz {
        access_log off;
        return 200;
    }

    location ^~ /assets/ {
        access_log off;
        add_header Cache-Control "public, max-age=31536000, immutable";
        try_files $uri =404;
    }

    location ^~ /fonts/ {
        access_log off;
        add_header Cache-Control "public, max-age=31536000, immutable";
        try_files $uri =404;
    }

    location ~* \.(?:css|js|json|map|png|svg|ico|woff|woff2)$ {
        access_log off;
        try_files $uri =404;
    }

    location = /index.html {
        add_header Cache-Control "no-cache" always;
        try_files $uri =404;
    }

    location / {
        add_header Cache-Control "no-cache" always;
        try_files $uri $uri/ /index.html;
    }
}
NGINX_CONF
EXPOSE 80
CMD ["nginx", "-g", "daemon off;"]
