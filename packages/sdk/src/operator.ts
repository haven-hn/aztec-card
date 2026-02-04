// packages/sdk/src/operator.ts
import type { AztecAddress } from "@aztec/aztec.js/addresses";
import type { Fq } from "@aztec/aztec.js/fields";
import type { AztecNode } from "@aztec/aztec.js/node";
import type { BaseWallet } from "@aztec/wallet-sdk/base-wallet";
import type { ExportableCardData } from "./types";

export interface OperatorClientConfig {
  wallet: BaseWallet;
  from: AztecAddress;
  signingKey: Fq;
  node: AztecNode;
}

export class CardOperatorClient {
  private readonly wallet: BaseWallet;
  private readonly from: AztecAddress;
  private readonly signingKey: Fq;
  private readonly node: AztecNode;

  constructor(config: OperatorClientConfig) {
    this.wallet = config.wallet;
    this.from = config.from;
    this.signingKey = config.signingKey;
    this.node = config.node;
  }

  async importEscrow(data: ExportableCardData) {
    const { AztecAddress } = await import("@aztec/aztec.js/addresses");
    const { Fr } = await import("@aztec/aztec.js/fields");
    const { ContractInstanceWithAddressSchema } = await import("@aztec/stdlib/contract");
    const { CardEscrowContract, CardEscrowContractArtifact } = await import("@aztec-card/contracts");

    const address = AztecAddress.fromString(data.address);
    const secretKey = Fr.fromString(data.secretKey);
    const contractInstance = ContractInstanceWithAddressSchema.parse(JSON.parse(data.instance));

    await this.wallet.registerContract(contractInstance, CardEscrowContractArtifact, secretKey);
    await this.wallet.registerSender(address);

    return CardEscrowContract.at(address, this.wallet);
  }

  async validateEscrow(
    escrowAddress: AztecAddress,
    expected: { tokenAddress: AztecAddress; operatorAddress: AztecAddress },
  ): Promise<boolean> {
    const { CardEscrowContract } = await import("@aztec-card/contracts");
    const escrow = await CardEscrowContract.at(escrowAddress, this.wallet);
    const config = await escrow.methods.get_config().simulate({ from: this.from });

    return (
      config.token_address.equals(expected.tokenAddress) &&
      config.operator_address.equals(expected.operatorAddress)
    );
  }

  async spend(escrowAddress: AztecAddress, amount: bigint) {
    const { Fr } = await import("@aztec/aztec.js/fields");
    const { CardEscrowContract, computeEpoch } = await import("@aztec-card/contracts");

    const epoch = await computeEpoch(this.node);
    const escrow = await CardEscrowContract.at(escrowAddress, this.wallet);

    const receipt = await escrow.methods
      .spend(amount, new Fr(epoch))
      .send({ from: this.from })
      .wait();

    return receipt.txHash;
  }

  async signWithdraw(escrowAddress: AztecAddress, amount: bigint): Promise<Buffer> {
    return this.sign(escrowAddress, amount, "withdraw");
  }

  async signSpendLimitChange(escrowAddress: AztecAddress, newLimit: bigint): Promise<Buffer> {
    return this.sign(escrowAddress, newLimit, "spendLimit");
  }

  async getPublicKey(): Promise<{ x: bigint; y: bigint }> {
    const { Schnorr } = await import("@aztec/foundation/crypto/schnorr");
    const schnorr = new Schnorr();
    return schnorr.computePublicKey(this.signingKey).then((p) => p.toBigInts());
  }

  async getEscrowBalance(escrowAddress: AztecAddress, tokenAddress: AztecAddress) {
    const { TokenContract } = await import("@aztec-card/contracts");
    const token = await TokenContract.at(tokenAddress, this.wallet);
    return token.methods.balance_of_private(escrowAddress).simulate({ from: escrowAddress }) as Promise<bigint>;
  }

  async getTimelocks(escrowAddress: AztecAddress) {
    const { CardEscrowContract } = await import("@aztec-card/contracts");
    const escrow = await CardEscrowContract.at(escrowAddress, this.wallet);
    return escrow.methods.get_timelocks_public().simulate({ from: this.from });
  }

  async getNonce(escrowAddress: AztecAddress) {
    const { CardEscrowContract } = await import("@aztec-card/contracts");
    const escrow = await CardEscrowContract.at(escrowAddress, this.wallet);
    return escrow.methods.get_nonce().simulate({ from: this.from });
  }

  async bumpNonce(escrowAddress: AztecAddress) {
    const { CardEscrowContract } = await import("@aztec-card/contracts");
    const escrow = await CardEscrowContract.at(escrowAddress, this.wallet);

    const receipt = await escrow.methods
      .bump_nonce()
      .send({ from: this.from })
      .wait();

    return receipt.txHash;
  }

  private async sign(
    escrowAddress: AztecAddress,
    value: bigint,
    action: "withdraw" | "spendLimit",
  ): Promise<Buffer> {
    const { CardEscrowContract, buildSignedEscrowMessage } = await import("@aztec-card/contracts");

    const escrow = await CardEscrowContract.at(escrowAddress, this.wallet);
    const nonce = await escrow.methods.get_nonce().simulate({ from: this.from });

    return buildSignedEscrowMessage(this.signingKey, escrowAddress, value, nonce, action);
  }
}
