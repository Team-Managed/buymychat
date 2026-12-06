export type Eip1193Request = {
  method: string;
  params?: unknown[] | Record<string, unknown>;
};

export type Eip1193Provider = {
  request(args: Eip1193Request): Promise<unknown>;
};

export type TxParams = {
  from: string;
  to: string;
  value?: string;
  data?: string;
  gas: string;
  maxFeePerGas: string;
  maxPriorityFeePerGas: string;
};

export type AllowanceCall = {
  to: string;
  data: string;
};

export type TxReceipt = {
  blockNumber: string;
  status?: string | number;
};

export type SubmitResult = {
  txHash: string;
  receiptBlockHex: string;
};

export async function connectHederaWallet(_provider: Eip1193Provider): Promise<string> {
  return "";
}

export async function buildFundTxParams(
  _provider: Eip1193Provider,
  from: string,
  to: string,
  _amountHbar: number,
): Promise<TxParams> {
  return {
    from,
    to,
    value: "0x0",
    gas: "0x0",
    maxFeePerGas: "0x0",
    maxPriorityFeePerGas: "0x0",
  };
}

export function buildRefillBudgetCall(
  _owner: string,
  spender: string,
  _amountHbar: number,
): AllowanceCall {
  return { to: spender, data: "0x" };
}

export async function submitAndWaitNextReady(
  _provider: Eip1193Provider,
  sendTx: () => Promise<string>,
  _checkAccountReady?: () => Promise<boolean>,
  _pollIntervalMs = 250,
): Promise<SubmitResult> {
  const txHash = await sendTx();
  return { txHash, receiptBlockHex: "0x0" };
}
