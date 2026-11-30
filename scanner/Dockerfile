FROM node:24-alpine
WORKDIR /app
COPY package*.json ./
RUN npm ci --omit=dev
RUN npm install --omit=dev @aws-sdk/client-s3@3
COPY . .
USER node
EXPOSE 3000
CMD ["node", "-r", "./s3-reports.cjs", "server.js"]
