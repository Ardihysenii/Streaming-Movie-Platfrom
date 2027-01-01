// Only public catalogue reads. Never relay caller credentials, headers or redirects.
const tmdbPath = /^(?:(?:movie|tv|person)\/(?:popular|top_rated|now_playing|on_the_air|\d+(?:\/(?:images|recommendations|similar|movie_credits|season\/\d+))?)|company\/\d+|find\/tt\d+|genre\/(?:movie|tv)\/list|trending\/(?:movie|tv|all)\/(?:day|week)|(?:search|discover)\/(?:movie|person|tv|multi))$/;
const allowed = new Set([
  "language", "include_image_language", "append_to_response", "external_source", "page",
  "query", "sort_by", "with_genres", "with_networks", "with_original_language", "with_companies",
  "vote_count.gte", "primary_release_date.gte", "primary_release_date.lte", "first_air_date.lte",
  "first_air_date.gte", "year", "region", "include_adult", "include_video", "primary_release_year",
  "first_air_date_year", "with_watch_monetization_types", "with_watch_providers", "watch_region", "without_genres",
]);

export async function GET(request: Request, ctx: RouteContext<"/api/catalog/[...path]">) {
  const [provider, ...segments] = (await ctx.params).path;
  const path = segments.join("/");
  const fanart = provider === "fanart";
  if (request.headers.get("sec-fetch-site") === "cross-site") return new Response(null, { status: 403 });
  if (request.url.length > 2048 || (fanart ? !/^(movies|tv)\/\d+$/.test(path)
    : provider !== "tmdb" || !tmdbPath.test(path))) return new Response(null, { status: 404 });

  const url = new URL(path, fanart ? "https://webservice.fanart.tv/v3.2/" : "https://api.themoviedb.org/3/");
  const key = fanart ? process.env.FANART_API_KEY || process.env.NEXT_PUBLIC_FANART_API_KEY
    : process.env.TMDB_API_KEY || process.env.NEXT_PUBLIC_TMDB_API_KEY;
  const client = fanart && (process.env.FANART_CLIENT_KEY || process.env.NEXT_PUBLIC_FANART_CLIENT_KEY);
  if (!key && !client) return new Response(null, { status: 503 });
  if (key) url.searchParams.set("api_key", key.trim());
  if (client) url.searchParams.set("client_key", client.trim());
  if (!fanart) {
    for (const [name, value] of new URL(request.url).searchParams) {
      if (allowed.has(name)) url.searchParams.set(name, value);
    }
  }
  try {
    const response = await fetch(url, { redirect: "error", signal: AbortSignal.timeout(10000) });
    if (!response.ok) return new Response(null, { status: response.status });
    return Response.json(await response.json(), {
      headers: { "Cache-Control": path.startsWith("search/") ? "private, no-store" : "public, s-maxage=900, stale-while-revalidate=3600" },
    });
  } catch {
    return new Response(null, { status: 502 });
  }
}
