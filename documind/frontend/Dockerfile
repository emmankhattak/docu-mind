FROM node:22-alpine
WORKDIR /app
COPY package*.json ./
RUN npm install
COPY . .

# Next.js bakes NEXT_PUBLIC_* values into the JS bundle at build time.
# Railway only passes a service variable into a Dockerfile build if it's declared as ARG.
ARG NEXT_PUBLIC_API_URL
ENV NEXT_PUBLIC_API_URL=$NEXT_PUBLIC_API_URL

RUN npm run build
# next start reads $PORT, which Railway sets
CMD ["npm","start"]
