FROM node:20-alpine AS builder
WORKDIR /app

# Copy shared catalog so web/src/lib/api.ts can resolve ../../../shared/problems.json
COPY shared ./shared

WORKDIR /app/web
COPY web/package*.json ./
RUN npm ci

COPY web ./
ARG VITE_API_BASE_URL=http://localhost:8787
ARG VITE_SUPABASE_URL=
ARG VITE_SUPABASE_ANON_KEY=
ENV VITE_API_BASE_URL=$VITE_API_BASE_URL
ENV VITE_SUPABASE_URL=$VITE_SUPABASE_URL
ENV VITE_SUPABASE_ANON_KEY=$VITE_SUPABASE_ANON_KEY

RUN npm run build

FROM nginx:alpine AS runner
COPY web/nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=builder /app/web/dist /usr/share/nginx/html
EXPOSE 80
CMD ["nginx", "-g", "daemon off;"]
