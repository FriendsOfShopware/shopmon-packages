export const PUBLIC_CACHE_TAG = "composer-public";

export async function purgeByCacheTags(tags: string[], ctx: Partial<ExecutionContext>) {
  if (!ctx.cache) {
    console.warn("ctx.cache is not available, skipping cache purge");
    return;
  }
  const result = await ctx.cache.purge({ tags });
  if (!result.success) {
    throw new Error(`Cache purge failed: ${JSON.stringify(result.errors)}`);
  }
}
