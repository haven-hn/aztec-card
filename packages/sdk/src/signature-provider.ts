import type { AztecAddress } from "@aztec/aztec.js/addresses";

export interface SignatureProvider {
  signWithdraw(escrowAddress: AztecAddress, amount: bigint): Promise<Buffer>;
  signSpendLimitChange(escrowAddress: AztecAddress, newLimit: bigint): Promise<Buffer>;
}

export class HttpSignatureProvider implements SignatureProvider {
  constructor(private readonly operatorUrl: string) {}

  async signWithdraw(escrowAddress: AztecAddress, amount: bigint): Promise<Buffer> {
    const res = await fetch(`${this.operatorUrl}/api/sign-withdraw`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        escrowAddress: escrowAddress.toString(),
        amount: amount.toString(),
      }),
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({ error: res.statusText }));
      throw new Error(`signWithdraw failed: ${(err as any).error ?? res.statusText}`);
    }
    const { signature } = (await res.json()) as { signature: number[] };
    return Buffer.from(signature);
  }

  async signSpendLimitChange(escrowAddress: AztecAddress, newLimit: bigint): Promise<Buffer> {
    const res = await fetch(`${this.operatorUrl}/api/sign-limit`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        escrowAddress: escrowAddress.toString(),
        newLimit: newLimit.toString(),
      }),
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({ error: res.statusText }));
      throw new Error(`signSpendLimitChange failed: ${(err as any).error ?? res.statusText}`);
    }
    const { signature } = (await res.json()) as { signature: number[] };
    return Buffer.from(signature);
  }
}

export class LocalSignatureProvider implements SignatureProvider {
  private readonly signingKey: import("@aztec/aztec.js/fields").Fq;
  private readonly wallet: import("@aztec/wallet-sdk/base-wallet").BaseWallet;

  constructor(signingKey: import("@aztec/aztec.js/fields").Fq, wallet: import("@aztec/wallet-sdk/base-wallet").BaseWallet) {
    this.signingKey = signingKey;
    this.wallet = wallet;
  }

  async signWithdraw(escrowAddress: AztecAddress, amount: bigint): Promise<Buffer> {
    return this.sign(escrowAddress, amount, "withdraw");
  }

  async signSpendLimitChange(escrowAddress: AztecAddress, newLimit: bigint): Promise<Buffer> {
    return this.sign(escrowAddress, newLimit, "spendLimit");
  }

  private async sign(
    escrowAddress: AztecAddress,
    value: bigint,
    action: "withdraw" | "spendLimit",
  ): Promise<Buffer> {
    const { CardEscrowContract, buildSignedEscrowMessage } = await import("@aztec-card/contracts");

    const escrow = await CardEscrowContract.at(escrowAddress, this.wallet);
    const nonce = await escrow.methods.get_nonce().simulate({ from: escrowAddress });

    return buildSignedEscrowMessage(this.signingKey, escrowAddress, value, nonce, action);
  }
}
