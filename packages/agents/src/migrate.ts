import { migrate, neonSql } from "./db.ts";

// pnpm --filter @buymychat/agents db:migrate, with DATABASE_URL from `vercel env pull`.
const count = await migrate(neonSql());
console.log(`Applied ${count} schema statements.`);
