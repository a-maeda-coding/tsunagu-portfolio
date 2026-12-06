export function redirectToCheckout(checkoutUrl: string): void {
  const url = new URL(checkoutUrl);

  if (url.protocol !== "https:") {
    throw new Error("Checkout URL must use HTTPS.");
  }

  window.location.assign(url.toString());
}
