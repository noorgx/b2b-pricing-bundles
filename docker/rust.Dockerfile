# Toolchain for the Rust Shopify Functions: wasm target, clippy, rustfmt, function-runner.
FROM rust:1-slim-bookworm
RUN rustup target add wasm32-unknown-unknown && rustup component add clippy rustfmt
ARG FUNCTION_RUNNER_VERSION=v9.2.4
ARG FUNCTION_RUNNER_SHA256=d2ec87aee3d79673331ef1111d1ebbdc1187212a2d539235a04d3dc80b2d1fbe
ADD https://github.com/Shopify/function-runner/releases/download/${FUNCTION_RUNNER_VERSION}/function-runner-x86_64-linux-${FUNCTION_RUNNER_VERSION}.gz /tmp/fr.gz
RUN echo "${FUNCTION_RUNNER_SHA256}  /tmp/fr.gz" | sha256sum -c - \
 && gunzip -c /tmp/fr.gz > /usr/local/bin/function-runner && chmod +x /usr/local/bin/function-runner && rm /tmp/fr.gz
WORKDIR /work
