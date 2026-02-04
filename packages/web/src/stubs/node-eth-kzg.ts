// Empty stub for @crate-crypto/node-eth-kzg
// This package uses native Node.js binaries that can't run in the browser
// This stub provides empty implementations that will throw if actually called

// Constants from the KZG package
export const BYTES_PER_BLOB = 131072;
export const BYTES_PER_COMMITMENT = 48;
export const BYTES_PER_FIELD_ELEMENT = 32;

export class DasContextJs {
  constructor() {
    // Don't throw in constructor - package may instantiate but not use
  }

  computeCellsAndKzgProofs() {
    throw new Error('DasContextJs.computeCellsAndKzgProofs is not available in browser environments');
  }

  recoverCellsAndKzgProofs() {
    throw new Error('DasContextJs.recoverCellsAndKzgProofs is not available in browser environments');
  }

  blobToKzgCommitment() {
    throw new Error('DasContextJs.blobToKzgCommitment is not available in browser environments');
  }

  verifyCellKzgProofBatch() {
    throw new Error('DasContextJs.verifyCellKzgProofBatch is not available in browser environments');
  }
}

// Create a lazy-initialized singleton
let kzgInstance: DasContextJs | null = null;

export function getKzg(): DasContextJs {
  if (!kzgInstance) {
    kzgInstance = new DasContextJs();
  }
  return kzgInstance;
}

export default {
  DasContextJs,
  BYTES_PER_BLOB,
  BYTES_PER_COMMITMENT,
  BYTES_PER_FIELD_ELEMENT,
  getKzg,
};
