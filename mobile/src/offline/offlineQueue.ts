import AsyncStorage from "@react-native-async-storage/async-storage";

export interface QueuedOfflineMutation {
  id: string;
  endpoint: string;
  method: "POST" | "PUT";
  payload: Record<string, any>;
  createdAt: string;
  summary: string;
  demoOnly?: boolean;
}

const QUEUE_KEY = "fzp_mobile_offline_queue_v1";

export const offlineQueue = {
  async list(): Promise<QueuedOfflineMutation[]> {
    try {
      const raw = await AsyncStorage.getItem(QUEUE_KEY);
      return raw ? JSON.parse(raw) : [];
    } catch {
      return [];
    }
  },

  async enqueue(item: Omit<QueuedOfflineMutation, "id" | "createdAt">): Promise<QueuedOfflineMutation[]> {
    const current = await this.list();
    const next: QueuedOfflineMutation = {
      ...item,
      id: `${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
      createdAt: new Date().toISOString(),
    };
    const updated = [...current, next];
    await AsyncStorage.setItem(QUEUE_KEY, JSON.stringify(updated));
    return updated;
  },

  async clear(): Promise<void> {
    await AsyncStorage.setItem(QUEUE_KEY, JSON.stringify([]));
  },

  async flush(baseUrl: string, token: string | null): Promise<{ synced: number; remaining: number }> {
    const current = await this.list();
    if (current.length === 0) return { synced: 0, remaining: 0 };

    const failed: QueuedOfflineMutation[] = [];
    let synced = 0;

    for (const item of current) {
      if (item.demoOnly || !token) {
        synced++;
        continue;
      }
      try {
        const res = await fetch(`${baseUrl}${item.endpoint}`, {
          method: item.method,
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify(item.payload),
        });
        if (res.ok) {
          synced++;
        } else {
          failed.push(item);
        }
      } catch {
        failed.push(item);
      }
    }

    await AsyncStorage.setItem(QUEUE_KEY, JSON.stringify(failed));
    return { synced, remaining: failed.length };
  },
};
