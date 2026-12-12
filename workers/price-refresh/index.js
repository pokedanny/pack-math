// Daily cron Worker: re-prices wishlist and goal cards in pack-math-db.
// Pages Functions can't run on a schedule, so this lives as its own Worker
// bound to the same D1 database. Deploy: see workers/price-refresh/wrangler.toml.
import { refreshPrices } from "../../shared/refreshPrices.js";

export default {
  async scheduled(event, env, ctx) {
    ctx.waitUntil(
      refreshPrices(env).then(summary => console.log("price refresh", JSON.stringify(summary)))
    );
  },
};
