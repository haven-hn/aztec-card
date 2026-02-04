import { describe, test, expect, mock, beforeEach } from "bun:test";
import { HttpSignatureProvider } from "../src/signature-provider";

const mockAddress = {
  toString: () => "0x1234",
} as any;

describe("HttpSignatureProvider", () => {
  let provider: HttpSignatureProvider;
  const operatorUrl = "http://localhost:3000";

  beforeEach(() => {
    provider = new HttpSignatureProvider(operatorUrl);
  });

  test("signWithdraw calls correct endpoint", async () => {
    const mockSignature = [1, 2, 3, 4];
    const originalFetch = globalThis.fetch;
    globalThis.fetch = mock(async () =>
      new Response(JSON.stringify({ signature: mockSignature }), {
        headers: { "Content-Type": "application/json" },
      })
    ) as any;

    const result = await provider.signWithdraw(mockAddress, 1000n);

    expect(globalThis.fetch).toHaveBeenCalledWith(
      `${operatorUrl}/api/sign-withdraw`,
      expect.objectContaining({
        method: "POST",
        body: JSON.stringify({
          escrowAddress: "0x1234",
          amount: "1000",
        }),
      }),
    );
    expect(result).toEqual(Buffer.from(mockSignature));

    globalThis.fetch = originalFetch;
  });

  test("signSpendLimitChange calls correct endpoint", async () => {
    const mockSignature = [5, 6, 7, 8];
    const originalFetch = globalThis.fetch;
    globalThis.fetch = mock(async () =>
      new Response(JSON.stringify({ signature: mockSignature }), {
        headers: { "Content-Type": "application/json" },
      })
    ) as any;

    const result = await provider.signSpendLimitChange(mockAddress, 500n);

    expect(globalThis.fetch).toHaveBeenCalledWith(
      `${operatorUrl}/api/sign-limit`,
      expect.objectContaining({
        method: "POST",
        body: JSON.stringify({
          escrowAddress: "0x1234",
          newLimit: "500",
        }),
      }),
    );
    expect(result).toEqual(Buffer.from(mockSignature));

    globalThis.fetch = originalFetch;
  });

  test("signWithdraw throws on HTTP error", async () => {
    const originalFetch = globalThis.fetch;
    globalThis.fetch = mock(async () =>
      new Response(JSON.stringify({ error: "Unauthorized" }), { status: 401 })
    ) as any;

    await expect(provider.signWithdraw(mockAddress, 1000n)).rejects.toThrow();

    globalThis.fetch = originalFetch;
  });
});
