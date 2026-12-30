import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { Address, Hex } from "viem";
import type { LimitOrderStatus, StoredLimitOrder } from "@/lib/limitOrders";

/**
 * Storage abstraction for off-chain signed limit orders.
 *
 * MVP implementation uses an in-memory map backed by optional local JSON persistence
 * (controlled by `LIMIT_ORDERS_STORE_PATH` / `LIMIT_ORDERS_PERSIST`), so local dev and
 * keeper testing work out-of-the-box without requiring a DB.
 *
 * To upgrade to Postgres / Upstash Redis / Vercel KV in production, implement
 * `LimitOrderRepository` and wire it in `getLimitOrderStore()` behind an env flag
 * (e.g., `DATABASE_URL` or `UPSTASH_REDIS_REST_URL`).
 */
export interface LimitOrderRepository {
  create(order: StoredLimitOrder): StoredLimitOrder;
  getById(id: string): StoredLimitOrder | undefined;
  findByMakerAndNonce(maker: Address, nonce: string): StoredLimitOrder | undefined;
  listByMaker(maker: Address): StoredLimitOrder[];
  listOpen(): StoredLimitOrder[];
  markCancelled(id: string): StoredLimitOrder | undefined;
  markFilled(id: string, txHash: Hex): StoredLimitOrder | undefined;
}

const DEFAULT_PERSIST_FILE = path.join(os.tmpdir(), "inktus-limit-orders-v1.json");

function getPersistPath(): string | null {
  if (process.env.LIMIT_ORDERS_PERSIST === "0") return null;
  const custom = process.env.LIMIT_ORDERS_STORE_PATH?.trim();
  return custom || DEFAULT_PERSIST_FILE;
}

class MvpLimitOrderStore implements LimitOrderRepository {
  private readonly orders = new Map<string, StoredLimitOrder>();
  private hydrated = false;

  private ensureHydrated() {
    if (this.hydrated) return;
    this.hydrated = true;
    const filePath = getPersistPath();
    if (!filePath) return;
    try {
      if (!fs.existsSync(filePath)) return;
      const raw = fs.readFileSync(filePath, "utf8");
      const parsed = JSON.parse(raw) as unknown;
      if (!Array.isArray(parsed)) return;
      for (const item of parsed) {
        if (item && typeof item === "object" && typeof (item as StoredLimitOrder).id === "string") {
          const rec = item as StoredLimitOrder;
          this.orders.set(rec.id, rec);
        }
      }
    } catch {
      // Read-only or ephemeral filesystem (e.g. serverless) — fall back silently to in-memory map
    }
  }

  private flush() {
    const filePath = getPersistPath();
    if (!filePath) return;
    try {
      fs.writeFileSync(filePath, JSON.stringify(Array.from(this.orders.values()), null, 2), "utf8");
    } catch {
      // Non-fatal in read-only serverless environments
    }
  }

  private refreshExpirations(): boolean {
    const nowSec = Math.floor(Date.now() / 1000);
    let dirty = false;
    for (const [id, rec] of this.orders) {
      if (rec.status === "OPEN") {
        const exp = Number(rec.order.expiry);
        if (!Number.isFinite(exp) || exp <= nowSec) {
          this.orders.set(id, {
            ...rec,
            status: "EXPIRED",
            updatedAt: new Date().toISOString(),
          });
          dirty = true;
        }
      }
    }
    if (dirty) this.flush();
    return dirty;
  }

  create(order: StoredLimitOrder): StoredLimitOrder {
    this.ensureHydrated();
    this.orders.set(order.id, order);
    this.flush();
    return order;
  }

  getById(id: string): StoredLimitOrder | undefined {
    this.ensureHydrated();
    this.refreshExpirations();
    return this.orders.get(id);
  }

  findByMakerAndNonce(maker: Address, nonce: string): StoredLimitOrder | undefined {
    this.ensureHydrated();
    const makerLow = maker.toLowerCase();
    for (const rec of this.orders.values()) {
      if (rec.order.maker.toLowerCase() === makerLow && rec.order.nonce === nonce) {
        return rec;
      }
    }
    return undefined;
  }

  listByMaker(maker: Address): StoredLimitOrder[] {
    this.ensureHydrated();
    this.refreshExpirations();
    const makerLow = maker.toLowerCase();
    return Array.from(this.orders.values())
      .filter((o) => o.order.maker.toLowerCase() === makerLow)
      .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
  }

  listOpen(): StoredLimitOrder[] {
    this.ensureHydrated();
    this.refreshExpirations();
    return Array.from(this.orders.values())
      .filter((o) => o.status === "OPEN")
      .sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt));
  }

  private updateStatus(
    id: string,
    status: LimitOrderStatus,
    patch?: Partial<StoredLimitOrder>,
  ): StoredLimitOrder | undefined {
    this.ensureHydrated();
    const existing = this.orders.get(id);
    if (!existing) return undefined;
    const updated: StoredLimitOrder = {
      ...existing,
      ...patch,
      status,
      updatedAt: new Date().toISOString(),
    };
    this.orders.set(id, updated);
    this.flush();
    return updated;
  }

  markCancelled(id: string): StoredLimitOrder | undefined {
    return this.updateStatus(id, "CANCELLED", { cancelledAt: new Date().toISOString() });
  }

  markFilled(id: string, txHash: Hex): StoredLimitOrder | undefined {
    return this.updateStatus(id, "FILLED", {
      filledAt: new Date().toISOString(),
      fillTxHash: txHash,
    });
  }
}

const globalForStore = globalThis as unknown as {
  __inktusLimitOrderStore?: LimitOrderRepository;
};

export function getLimitOrderStore(): LimitOrderRepository {
  if (!globalForStore.__inktusLimitOrderStore) {
    globalForStore.__inktusLimitOrderStore = new MvpLimitOrderStore();
  }
  return globalForStore.__inktusLimitOrderStore;
}
