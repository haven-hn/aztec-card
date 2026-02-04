export interface ExportableCardData {
  address: string;
  secretKey: string;
  /** Serialized ContractInstanceWithAddress JSON */
  instance: string;
  tokenAddress: string;
  operatorAddress: string;
}

export function createExportData(
  address: string,
  secretKey: string,
  instance: string,
  tokenAddress: string,
  operatorAddress: string,
): ExportableCardData {
  return { address, secretKey, instance, tokenAddress, operatorAddress };
}

export function parseExportData(jsonString: string): ExportableCardData {
  const data = JSON.parse(jsonString);
  for (const field of ["address", "secretKey", "instance", "tokenAddress"]) {
    if (!data[field]) {
      throw new Error(`Missing required field: ${field}`);
    }
  }
  return data as ExportableCardData;
}

export function serializeExportData(data: ExportableCardData): string {
  return JSON.stringify(data);
}
