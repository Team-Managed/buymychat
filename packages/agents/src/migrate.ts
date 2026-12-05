import { migrate, neonSql } from "./db.ts";

// pnpm --filter @buymychat/agents db:migrate [last file], with DATABASE_URL from `vercel env pull`.
// Name the last file to stop there, e.g. 006_rename.sql before the deploy and 006b_drop_old_names.sql after it.
const applied = await migrate(neonSql(), process.argv[2]);
console.log(applied.length ? `Applied ${applied.join(", ")}.` : "Nothing to apply.");
