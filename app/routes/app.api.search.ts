import type { LoaderFunctionArgs } from "react-router";
import { adminContext } from "../server/context.server";

const KINDS = ["products", "collections", "variants"] as const;

export const loader = async ({ request }: LoaderFunctionArgs) => {
  const { gateway } = await adminContext(request);
  const url = new URL(request.url);
  const kind =
    KINDS.find((k) => k === url.searchParams.get("kind")) ?? "products";
  const q = (url.searchParams.get("q") ?? "").slice(0, 60);
  return { items: await gateway.search(kind, q) };
};
