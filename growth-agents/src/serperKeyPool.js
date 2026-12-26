'use strict';
require('dotenv').config();

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

class SerperKeyPool {
  constructor() {
    this.slots = [];
    this.initialized = false;
    this.initPromise = null;
    this.totalUsedThisProcess = 0;
  }

  loadConfiguredKeys() {
    const rawList = [
      process.env.SERPER_API_KEYS || '',
      process.env.SERPER_API_KEY || ''
    ].join(',');

    // Also pick up SERPER_API_KEY_1 .. SERPER_API_KEY_20 if user puts numbered vars in .env
    const numbered = [];
    for (let i = 1; i <= 25; i++) {
      if (process.env[`SERPER_API_KEY_${i}`]) {
        numbered.push(process.env[`SERPER_API_KEY_${i}`]);
      }
    }

    const all = `${rawList},${numbered.join(',')}`
      .split(/[\s,;|\r\n]+/)
      .map((k) => k.trim())
      .filter((k) => k.length >= 24);

    return [...new Set(all)];
  }

  hasAnyKeyConfigured() {
    return this.loadConfiguredKeys().length > 0;
  }

  async init() {
    if (this.initialized) return this.slots;
    if (this.initPromise) return this.initPromise;

    this.initPromise = (async () => {
      const keys = this.loadConfiguredKeys();
      if (keys.length === 0) {
        this.slots = [];
        this.initialized = true;
        return this.slots;
      }

      const checked = await Promise.all(keys.map(async (key, idx) => {
        const masked = `Key#${idx + 1}(...${key.slice(-6)})`;
        const ctrl = new AbortController();
        const t = setTimeout(() => ctrl.abort(), 8000);
        try {
          const res = await fetch('https://google.serper.dev/account', {
            signal: ctrl.signal,
            headers: { 'X-API-KEY': key }
          });
          if (!res.ok) {
            return { key, masked, balance: 0, rateLimit: 5, active: false, reason: `HTTP_${res.status}` };
          }
          const data = await res.json();
          const balance = typeof data.balance === 'number' ? data.balance : 0;
          const rateLimit = typeof data.rateLimit === 'number' && data.rateLimit > 0 ? data.rateLimit : 5;
          // Safe min interval per key (e.g. 5 req/s -> 240ms spacing = ~4.1 req/s)
          const minIntervalMs = Math.max(220, Math.ceil(1000 / Math.max(1, rateLimit - 0.8)));
          return {
            key,
            masked,
            initialBalance: balance,
            balance,
            used: 0,
            rateLimit,
            minIntervalMs,
            nextAvailableAt: 0,
            cooldownUntil: 0,
            active: balance > 0
          };
        } catch {
          // If /account check transiently fails, keep key optimistically enabled
          return {
            key,
            masked,
            initialBalance: 100,
            balance: 100,
            used: 0,
            rateLimit: 5,
            minIntervalMs: 250,
            nextAvailableAt: 0,
            cooldownUntil: 0,
            active: true
          };
        } finally {
          clearTimeout(t);
        }
      }));

      this.slots = checked.filter((s) => s.active && s.balance > 0);
      const inactive = checked.filter((s) => !s.active || s.balance <= 0);
      const totalCredits = this.slots.reduce((acc, s) => acc + s.balance, 0);
      console.log(
        `[Serper Key Pool] Active Keys: ${this.slots.length}/${keys.length} | Total Available Credits: ${totalCredits.toLocaleString()}` +
        (inactive.length ? ` (Skipped ${inactive.length} empty/invalid key(s))` : '')
      );

      this.initialized = true;
      return this.slots;
    })();

    return this.initPromise;
  }

  pickNextSlot() {
    const now = Date.now();
    const usable = this.slots.filter((s) => s.active && s.balance > 0 && s.cooldownUntil <= now);
    if (usable.length === 0) {
      // Check if any key is merely in a short 429 cooldown
      const cooling = this.slots.filter((s) => s.active && s.balance > 0);
      if (cooling.length === 0) return null;
      cooling.sort((a, b) => a.cooldownUntil - b.cooldownUntil);
      return cooling[0];
    }
    // Choose the key ready soonest (ties broken by highest remaining balance)
    usable.sort((a, b) => {
      const aReady = Math.max(now, a.nextAvailableAt);
      const bReady = Math.max(now, b.nextAvailableAt);
      if (aReady !== bReady) return aReady - bReady;
      return b.balance - a.balance;
    });
    return usable[0];
  }

  /**
   * Executes a POST request against `https://google.serper.dev/${endpoint}`
   * with automatic per-key rate-pacing, round-robin load balancing, and instant failover.
   */
  async request(endpoint, bodyObj, maxAttempts = 4) {
    await this.init();
    if (this.slots.length === 0) return null;

    for (let attempt = 0; attempt < maxAttempts; attempt++) {
      const slot = this.pickNextSlot();
      if (!slot) return null;

      const now = Date.now();
      const targetStart = Math.max(now, slot.nextAvailableAt, slot.cooldownUntil);
      slot.nextAvailableAt = targetStart + slot.minIntervalMs;
      const waitMs = targetStart - now;
      if (waitMs > 0) await sleep(waitMs);

      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 11000);
      try {
        const res = await fetch(`https://google.serper.dev/${endpoint}`, {
          method: 'POST',
          signal: ctrl.signal,
          headers: {
            'X-API-KEY': slot.key,
            'Content-Type': 'application/json'
          },
          body: JSON.stringify(bodyObj)
        });

        if (res.ok) {
          slot.balance = Math.max(0, slot.balance - 1);
          slot.used += 1;
          this.totalUsedThisProcess += 1;
          if (slot.balance <= 0) {
            slot.active = false;
            console.log(`[Serper Key Pool] ${slot.masked} reached 0 credits — auto-switching to remaining active keys.`);
          }
          return await res.json();
        }

        if (res.status === 429) {
          slot.cooldownUntil = Date.now() + 2000;
          continue;
        }

        if (res.status === 400 || res.status === 402 || res.status === 403) {
          const errTxt = await res.text().catch(() => '');
          if (/credit|quota|balance|unauthorized|invalid/i.test(errTxt) || res.status === 403 || res.status === 402) {
            slot.active = false;
            slot.balance = 0;
            console.warn(`[Serper Key Pool] Disabled ${slot.masked} (${res.status}) — failing over to next key.`);
            continue;
          }
          return null;
        }
      } catch {
        // Network timeout on this attempt; retry on next available slot
      } finally {
        clearTimeout(timer);
      }
    }
    return null;
  }

  getStats() {
    const activeKeys = this.slots.filter((s) => s.active && s.balance > 0).length;
    const remainingCredits = this.slots.reduce((acc, s) => acc + (s.active ? s.balance : 0), 0);
    return {
      activeKeys,
      totalSlots: this.slots.length,
      usedThisRun: this.totalUsedThisProcess,
      remainingCredits
    };
  }
}

const serperPool = new SerperKeyPool();

module.exports = { serperPool, SerperKeyPool };
