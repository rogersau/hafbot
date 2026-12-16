import type { PostgresDatabaseCapability } from "./postgres-capability";
import type { BillingManagementStore } from "../billing/management";
import { PostgresBillingSyncStore } from "./postgres-billing-sync-store";

export class PostgresBillingManagementStore implements BillingManagementStore {
  private readonly billing: PostgresBillingSyncStore;
  constructor(private readonly database: PostgresDatabaseCapability) {
    this.billing = new PostgresBillingSyncStore(database);
  }
  readProjection(ownerId: string) {
    return this.billing.readProjection(ownerId);
  }
  async countAssignments(ownerId: string): Promise<number> {
    const row = await this.database
      .query<{ count: number }>(
        "SELECT COUNT(*) AS count FROM billing_guild_assignments WHERE owner_id = $1",
        [ownerId],
      )
      .then((rows) => rows[0] ?? null);
    return row?.count ?? 0;
  }
}
