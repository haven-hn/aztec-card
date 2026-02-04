// Stub for @aztec/ethereum/test
// These are Node.js-only testing utilities that can't run in the browser
// This stub provides empty implementations that will throw if actually called

export class EthCheatCodes {
  constructor() {
    throw new Error('EthCheatCodes is not available in browser environments - it requires Node.js');
  }
}

export class RollupCheatCodes {
  constructor() {
    throw new Error('RollupCheatCodes is not available in browser environments - it requires Node.js');
  }

  static create() {
    throw new Error('RollupCheatCodes is not available in browser environments - it requires Node.js');
  }
}

export class EthCheatCodesWithState {
  constructor() {
    throw new Error('EthCheatCodesWithState is not available in browser environments - it requires Node.js');
  }
}

export default {
  EthCheatCodes,
  RollupCheatCodes,
  EthCheatCodesWithState,
};
