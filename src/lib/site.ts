const production = process.env.VERCEL_PROJECT_PRODUCTION_URL || "streaming-movie-platfrom.vercel.app";
export const site = new URL(process.env.SITE_URL || "https://" + production);
