FROM node:26-alpine AS builder
LABEL authors="jitsedesmet"

RUN npm install --global yarn@1.22.22

WORKDIR /var/www/sgv
COPY package.json yarn.lock ./

RUN yarn install --frozen-lockfile

ARG BASE_URL_REPLACE="http:\/\/localhost:3000"
COPY . .
RUN sed -i "s/http:\/\/localhost:3000/${BASE_URL_REPLACE}/g" src/lib/baseUrl.ts
RUN yarn run build


FROM nginx:1-alpine AS runner

COPY nginx.conf /etc/nginx/nginx.conf
COPY --from=builder /var/www/sgv/build/ /usr/share/nginx/html
