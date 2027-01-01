import { site } from "@/lib/site";

export default function sitemap() {
  return ["/", "/movies/", "/series/"].map(path => ({ url: new URL(path, site).href }));
}
