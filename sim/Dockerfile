FROM node:24-alpine
RUN apk add --no-cache openssl
WORKDIR /sim
# Self-signed certificate for the shop domain; the app trusts it through NODE_EXTRA_CA_CERTS.
RUN mkdir /sim-tls && openssl req -x509 -newkey rsa:2048 -nodes -days 3650 \
    -keyout /sim-tls/sim.key -out /sim-tls/sim.crt -subj "/CN=demo-b2b.myshopify.com" \
    -addext "subjectAltName=DNS:demo-b2b.myshopify.com" 2>/dev/null
RUN npm init -y >/dev/null && npm install --no-audit --no-fund graphql@16.15.0 >/dev/null
COPY contracts/shopify ./contracts/shopify
COPY sim/*.mjs ./sim/
RUN mkdir -p /certs && chown -R node /certs /sim-tls
USER node
EXPOSE 4400 443
CMD ["node", "sim/server.mjs"]
