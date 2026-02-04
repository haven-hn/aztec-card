const SERVER_URL = import.meta.env.VITE_SERVER_URL || "http://localhost:3000";

export interface OperatorInfo {
  address: string;
  schnorrPubkey: { x: string; y: string };
}

export interface IssueCardResponse {
  exportData: {
    address: string;
    secretKey: string;
    instance: string;
    tokenAddress: string;
    operatorAddress: string;
  };
  schnorrPubkey: { x: string; y: string };
}

let cachedOperatorInfo: OperatorInfo | null = null;

export async function getOperatorInfo(): Promise<OperatorInfo> {
  if (cachedOperatorInfo) return cachedOperatorInfo;
  const res = await fetch(`${SERVER_URL}/api/operator`);
  if (!res.ok) throw new Error(`Failed to fetch operator info: ${res.statusText}`);
  cachedOperatorInfo = await res.json();
  return cachedOperatorInfo!;
}

export async function issueCard(
  tokenAddress: string,
  spendLimit: string
): Promise<IssueCardResponse> {
  const res = await fetch(`${SERVER_URL}/api/issue-card`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ tokenAddress, initialSpendLimit: spendLimit }),
  });
  if (!res.ok) throw new Error(`Failed to issue card: ${res.statusText}`);
  return res.json();
}
