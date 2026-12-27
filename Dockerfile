FROM node:22-bookworm-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
ARG VITE_API_BASE_URL
RUN node -e "const u=new URL(process.argv[1]); if(u.protocol!=='https:') throw Error('An HTTPS API URL is required')" "$VITE_API_BASE_URL"
RUN VITE_API_BASE_URL=$VITE_API_BASE_URL npm run build

FROM nginx:stable-alpine AS runtime
ENV PORT=8080
COPY nginx/default.conf.template /etc/nginx/templates/default.conf.template
COPY --from=build /app/dist /usr/share/nginx/html
EXPOSE 8080
