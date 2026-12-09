# Stage 1: Build React + Vite production bundle
FROM node:20-alpine AS builder

WORKDIR /app

COPY package*.json ./
RUN npm ci

COPY . .

ARG VITE_AI_ANALYSIS_MODE=live
ARG VITE_PROPERTY_ANALYSIS_DEMO=false
ARG VITE_GOOGLE_CLIENT_ID=""
ENV VITE_AI_ANALYSIS_MODE=$VITE_AI_ANALYSIS_MODE
ENV VITE_PROPERTY_ANALYSIS_DEMO=$VITE_PROPERTY_ANALYSIS_DEMO
ENV VITE_GOOGLE_CLIENT_ID=$VITE_GOOGLE_CLIENT_ID

RUN if [ "$VITE_AI_ANALYSIS_MODE" = "demo" ] || [ "$VITE_PROPERTY_ANALYSIS_DEMO" = "true" ]; then \
      echo "ERROR: Production frontend build refused with demo flags enabled." >&2; exit 1; \
    fi && \
    npm run build && \
    ! grep -rq "Lakeview Residency (Sample)" /app/dist/assets/

# Stage 2: Nginx static server + reverse proxy
FROM nginx:alpine

COPY nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=builder /app/dist /usr/share/nginx/html
RUN chmod -R a+rX /usr/share/nginx/html /etc/nginx/conf.d/default.conf

EXPOSE 80

CMD ["nginx", "-g", "daemon off;"]
