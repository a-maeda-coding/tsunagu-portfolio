import { describe, expect, it } from "vitest";

import { redirectToCheckout } from "./checkout";

describe("redirectToCheckout", () => {
  it("HTTPS以外のCheckout URLへは移動しない", () => {
    expect(() => redirectToCheckout("javascript:alert(1)")).toThrow(
      "Checkout URL must use HTTPS.",
    );
  });
});
