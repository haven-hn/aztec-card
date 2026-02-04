// packages/sdk/src/user.ts
import type { AztecAddress } from "@aztec/aztec.js/addresses";
import type { BaseWallet } from "@aztec/wallet-sdk/base-wallet";
import type { SignatureProvider } from "./signature-provider";
import type { ExportableCardData } from "./types";

export interface UserClientConfig {
  wallet: BaseWallet;
  from: AztecAddress;
  signatureProvider: SignatureProvider;
}

export class CardUserClient {
  private readonly wallet: BaseWallet;
  private readonly from: AztecAddress;
  private readonly signatureProvider: SignatureProvider;

  constructor(config: UserClientConfig) {
    this.wallet = config.wallet;
    this.from = config.from;
    this.signatureProvider = config.signatureProvider;
  }

  async createEscrow(opts: {
    tokenAddress: AztecAddress;
    operatorAddress: AztecAddress;
    operatorSchnorrPubkey: { x: bigint; y: bigint };
    spendLimit: bigint;
  }) {
    const { Fr } = await import("@aztec/aztec.js/fields");
    const { Contract } = await import("@aztec/aztec.js/contracts");
    const { deriveKeys } = await import("@aztec/stdlib/keys");
    const { computePartialAddress } = await import("@aztec/stdlib/contract");
    const { CardEscrowContract, CardEscrowContractArtifact } = await import("@aztec-card/contracts");

    const contractSecretKey = Fr.random();
    const contractPublicKeys = (await deriveKeys(contractSecretKey)).publicKeys;

    const contractDeployment = Contract.deployWithPublicKeys(
      contractPublicKeys,
      this.wallet,
      CardEscrowContractArtifact,
      [
        opts.tokenAddress,
        opts.operatorAddress,
        opts.operatorSchnorrPubkey.x,
        opts.operatorSchnorrPubkey.y,
        opts.spendLimit,
      ],
    );

    const escrowInstance = await contractDeployment.getInstance();
    const partialAddress = await computePartialAddress(escrowInstance);

    await this.wallet.registerContract(
      escrowInstance,
      CardEscrowContractArtifact,
      contractSecretKey,
    );

    const contract = await contractDeployment
      .send({ from: this.from })
      .deployed();

    return {
      contract: contract as typeof CardEscrowContract.prototype,
      secretKey: contractSecretKey,
      partialAddress,
    };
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

  async deposit(escrowAddress: AztecAddress, tokenAddress: AztecAddress, amount: bigint) {
    const { Fr } = await import("@aztec/aztec.js/fields");
    const { CardEscrowContract, TokenContract } = await import("@aztec-card/contracts");

    const escrow = await CardEscrowContract.at(escrowAddress, this.wallet);
    const token = await TokenContract.at(tokenAddress, this.wallet);
    const nonce = Fr.random();

    const transferCall = await token.methods
      .transfer_private_to_private(this.from, escrowAddress, amount, nonce)
      .getFunctionCall();

    const authwit = await this.wallet.createAuthWit(this.from, {
      caller: escrowAddress,
      call: transferCall,
    });

    const receipt = await escrow.methods
      .deposit(amount, nonce)
      .with({ authWitnesses: [authwit] })
      .send({ from: this.from })
      .wait();

    return receipt.txHash;
  }

  async withdraw(escrowAddress: AztecAddress, amount: bigint) {
    const { CardEscrowContract } = await import("@aztec-card/contracts");

    const signature = await this.signatureProvider.signWithdraw(escrowAddress, amount);

    const escrow = await CardEscrowContract.at(escrowAddress, this.wallet);
    const receipt = await escrow.methods
      .withdraw(amount, Array.from(signature))
      .send({ from: this.from })
      .wait();

    return receipt.txHash;
  }

  async changeSpendLimit(escrowAddress: AztecAddress, newLimit: bigint) {
    const { CardEscrowContract } = await import("@aztec-card/contracts");

    const signature = await this.signatureProvider.signSpendLimitChange(escrowAddress, newLimit);

    const escrow = await CardEscrowContract.at(escrowAddress, this.wallet);
    const receipt = await escrow.methods
      .change_spend_limit(newLimit, Array.from(signature))
      .send({ from: this.from })
      .wait();

    return receipt.txHash;
  }

  async prepareForceWithdraw(escrowAddress: AztecAddress, amount: bigint) {
    const { CardEscrowContract } = await import("@aztec-card/contracts");
    const escrow = await CardEscrowContract.at(escrowAddress, this.wallet);

    const receipt = await escrow.methods
      .prepare_forced_withdrawal(amount)
      .send({ from: this.from })
      .wait();

    return receipt.txHash;
  }

  async finalizeForceWithdraw(escrowAddress: AztecAddress, amount: bigint) {
    const { CardEscrowContract } = await import("@aztec-card/contracts");
    const escrow = await CardEscrowContract.at(escrowAddress, this.wallet);

    const receipt = await escrow.methods
      .finalize_forced_withdrawal(amount)
      .send({ from: this.from })
      .wait();

    return receipt.txHash;
  }

  async prepareForceSpendLimitChange(escrowAddress: AztecAddress, newLimit: bigint) {
    const { CardEscrowContract } = await import("@aztec-card/contracts");
    const escrow = await CardEscrowContract.at(escrowAddress, this.wallet);

    const receipt = await escrow.methods
      .prepare_forced_spend_limit_change(newLimit)
      .send({ from: this.from })
      .wait();

    return receipt.txHash;
  }

  async finalizeForceSpendLimitChange(escrowAddress: AztecAddress) {
    const { CardEscrowContract } = await import("@aztec-card/contracts");
    const escrow = await CardEscrowContract.at(escrowAddress, this.wallet);

    const receipt = await escrow.methods
      .finalize_forced_spend_limit_change()
      .send({ from: this.from })
      .wait();

    return receipt.txHash;
  }

  async cancelTimelocks(escrowAddress: AztecAddress, opts: { spendLimit?: boolean; withdraw?: boolean }) {
    const { CardEscrowContract } = await import("@aztec-card/contracts");
    const escrow = await CardEscrowContract.at(escrowAddress, this.wallet);

    const receipt = await escrow.methods
      .cancel_timelocks(opts.spendLimit ?? false, opts.withdraw ?? false)
      .send({ from: this.from })
      .wait();

    return receipt.txHash;
  }

  async getBalance(tokenAddress: AztecAddress) {
    const { TokenContract } = await import("@aztec-card/contracts");
    const token = await TokenContract.at(tokenAddress, this.wallet);
    return token.methods.balance_of_private(this.from).simulate({ from: this.from }) as Promise<bigint>;
  }

  async getEscrowBalance(escrowAddress: AztecAddress, tokenAddress: AztecAddress) {
    const { TokenContract } = await import("@aztec-card/contracts");
    const token = await TokenContract.at(tokenAddress, this.wallet);
    return token.methods.balance_of_private(escrowAddress).simulate({ from: escrowAddress }) as Promise<bigint>;
  }

  async getSpendLimit(escrowAddress: AztecAddress) {
    const { CardEscrowContract } = await import("@aztec-card/contracts");
    const escrow = await CardEscrowContract.at(escrowAddress, this.wallet);
    return escrow.methods.get_spend_limit().simulate({ from: this.from }) as Promise<bigint>;
  }

  async getConfig(escrowAddress: AztecAddress) {
    const { CardEscrowContract } = await import("@aztec-card/contracts");
    const escrow = await CardEscrowContract.at(escrowAddress, this.wallet);
    return escrow.methods.get_config().simulate({ from: this.from });
  }

  async getNonce(escrowAddress: AztecAddress) {
    const { CardEscrowContract } = await import("@aztec-card/contracts");
    const escrow = await CardEscrowContract.at(escrowAddress, this.wallet);
    return escrow.methods.get_nonce().simulate({ from: this.from });
  }

  async getTimelocks(escrowAddress: AztecAddress) {
    const { CardEscrowContract } = await import("@aztec-card/contracts");
    const escrow = await CardEscrowContract.at(escrowAddress, this.wallet);
    const [pub, priv] = await Promise.all([
      escrow.methods.get_timelocks_public().simulate({ from: this.from }),
      escrow.methods.get_timelocks_private().simulate({ from: this.from }),
    ]);
    return { public: pub, private: priv };
  }
}
