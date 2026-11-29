declare global {
  namespace App {
    interface Platform { env: { DB: D1Database; DATABASE_URL?: string; ENCRYPTION_KEY: string; SESSION_SECRET: string; CLOUDFLARE_ANALYTICS_TOKEN?: string; CLOUDFLARE_R2_POLICY_TOKEN?: string; R2_WEBHOOK_URL?: string; R2_WEBHOOK_SECRET?: string; GOOGLE_CLIENT_ID?: string; GOOGLE_CLIENT_SECRET?: string }; context: ExecutionContext; caches: CacheStorage }
  }
}
export {};
