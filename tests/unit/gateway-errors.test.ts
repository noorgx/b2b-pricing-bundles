// The Shopify library's admin.graphql throws for GraphQL errors instead of returning them.
// These tests use errors shaped like @shopify/shopify-api's GraphqlQueryError and HttpResponseError.
import { describe, expect, it } from "vitest";
import {
  createAdminGateway,
  PermanentAdminError,
  RetryableAdminError,
  ThrottledAdminError,
} from "../../app/server/admin/gateway";

const throwing = (err: unknown) =>
  createAdminGateway(async () => Promise.reject(err));

const libraryGraphqlError = (graphQLErrors: unknown[], extensions?: unknown) =>
  Object.assign(
    new Error(String((graphQLErrors[0] as { message: string }).message)),
    {
      name: "GraphqlQueryError",
      body: { errors: { graphQLErrors }, extensions },
    },
  );

describe("errors thrown by the Shopify client", () => {
  it("THROTTLED from the library is a throttle, with the refill time from throttleStatus", async () => {
    const err = libraryGraphqlError(
      [{ message: "Throttled", extensions: { code: "THROTTLED" } }],
      {
        cost: {
          requestedQueryCost: 10,
          throttleStatus: {
            currentlyAvailable: 0,
            restoreRate: 50,
            maximumAvailable: 1000,
          },
        },
      },
    );
    const result = throwing(err).setDiscountActive(
      "gid://shopify/DiscountAutomaticNode/1",
      true,
    );
    await expect(result).rejects.toBeInstanceOf(ThrottledAdminError);
    await expect(result).rejects.toMatchObject({ retryAfterMs: 200 });
  });

  it("other GraphQL errors (bad query, missing field) are permanent", async () => {
    const err = libraryGraphqlError([
      { message: "Field 'nam' doesn't exist on type 'Shop'" },
    ]);
    await expect(throwing(err).search("products", "x")).rejects.toBeInstanceOf(
      PermanentAdminError,
    );
  });

  it("HTTP 429 from the library is a throttle; 503 is retryable; 401 is permanent", async () => {
    const http = (code: number) =>
      Object.assign(new Error(`HTTP ${code}`), {
        name: "HttpResponseError",
        response: { code },
      });
    await expect(
      throwing(http(429)).search("products", ""),
    ).rejects.toBeInstanceOf(ThrottledAdminError);
    const unavailable = throwing(http(503)).search("products", "");
    await expect(unavailable).rejects.toBeInstanceOf(RetryableAdminError);
    await expect(unavailable).rejects.not.toBeInstanceOf(ThrottledAdminError);
    await expect(
      throwing(http(401)).search("products", ""),
    ).rejects.toBeInstanceOf(PermanentAdminError);
  });

  it("network failures are retryable", async () => {
    await expect(
      throwing(new TypeError("fetch failed")).search("products", ""),
    ).rejects.toBeInstanceOf(RetryableAdminError);
  });
});
