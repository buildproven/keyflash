type RedisCredentials = { url: string | undefined; token: string | undefined }

/**
 * The Redis address and token. Vercel's Upstash integration sets the
 * KV_REST_API_* names and keeps them current, so they win over UPSTASH_* values
 * typed in by hand. The two halves always come from the same pair.
 */
export function redisCredentials(
  env: Record<string, string | undefined> = process.env
): RedisCredentials {
  if (env.KV_REST_API_URL && env.KV_REST_API_TOKEN)
    return { url: env.KV_REST_API_URL, token: env.KV_REST_API_TOKEN }
  return {
    url: env.UPSTASH_REDIS_REST_URL,
    token: env.UPSTASH_REDIS_REST_TOKEN,
  }
}

export function isRedisConfigured(): boolean {
  const { url, token } = redisCredentials()
  return Boolean(url && token)
}
