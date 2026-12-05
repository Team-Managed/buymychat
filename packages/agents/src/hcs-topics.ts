import { HASHSCAN_URL, deviceClient } from "@buymychat/wallet/pocket";
import { TopicCreateTransaction } from "@hiero-ledger/sdk";
import { brokerPayer } from "./broker.ts";

// One-time setup (BMC-20): the broker's two HCS topics, created and paid for by the broker account. Only the broker's
// key may submit to them, and they have no admin key, so nobody can change or delete what's on them.
// pnpm --filter @buymychat/agents hcs:topics, with BROKER_ACCOUNT_ID and BROKER_PRIVATE_KEY in the repo's .env.
// A topic whose variable is already set is skipped, so running it again creates nothing.
const TOPICS = {
  HCS_LEDGER_TOPIC_ID: "BuyMyChat broker ledger (broker.buymychat.eth): earn, spend, offchain_cost",
  HCS_LINEAGE_TOPIC_ID: "BuyMyChat lineage: fork links between listings",
};

const payer = brokerPayer();
if (!payer) throw new Error("Set BROKER_ACCOUNT_ID and BROKER_PRIVATE_KEY in .env first.");
const client = deviceClient(payer);
try {
  for (const [name, memo] of Object.entries(TOPICS)) {
    if (process.env[name]?.trim()) {
      console.log(`${name} is already set; skipped.`);
      continue;
    }
    const response = await new TopicCreateTransaction().setTopicMemo(memo).setSubmitKey(client.operatorPublicKey!).execute(client);
    const { topicId } = await response.getReceipt(client);
    console.log(`${name}=${topicId}  ${HASHSCAN_URL}/topic/${topicId}  (created in ${HASHSCAN_URL}/transaction/${response.transactionId})`);
  }
} finally {
  client.close();
}
