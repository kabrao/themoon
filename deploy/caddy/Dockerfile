# Caddy with the layer4 plugin, so port 443 can also carry the voice relay (TURN over TLS)
# for friends on networks that block everything but normal web traffic.
# Pinned to a Caddy minor version (still gets its fixes). Bump both lines together.
FROM caddy:2.11-builder AS builder
# Pinned so a rebuild never picks up surprise changes. Update by changing this commit.
ARG CADDY_L4=83261eddca6a4a20bcdb8790f6393d9e6f140abf
RUN xcaddy build --with github.com/mholt/caddy-l4@${CADDY_L4}

FROM caddy:2.11
COPY --from=builder /usr/bin/caddy /usr/bin/caddy
