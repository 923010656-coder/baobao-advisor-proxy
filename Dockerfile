FROM node:20-slim

WORKDIR /app

# Install git (required by CodeBuddy CLI on Linux)
RUN apt-get update && apt-get install -y git bash && rm -rf /var/lib/apt/lists/*

# Install CodeBuddy CLI globally
RUN npm install -g @tencent-ai/codebuddy-code

COPY package.json ./
RUN npm install --production

COPY server.js ./

EXPOSE 3000

CMD ["node", "server.js"]
