// Daily cron Worker for Pack Math.
// Pages Functions can't run on a schedule, so this Worker just calls the
// site's POST /api/refresh-prices route, which re-prices wishlist and goal
// cards using the TCGAPI_KEY stored on the Pages project. One key, one copy.

export default {
  async scheduled(event, env, ctx) {
    ctx.waitUntil(run(env));
  },
};

async function run(env) {
  const res = await fetch(`${env.SITE_URL}/api/refresh-prices`, { method: "POST" });
  const body = await res.text();
  if (!res.ok) throw new Error(`refresh-prices ${res.status}: ${body.slice(0, 200)}`);
  console.log("price refresh", body);
}
