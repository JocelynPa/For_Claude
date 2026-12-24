// One-off CLI version of POST /vehicles/:id/telemetry/subscribe (see
// routes/vehicles.ts) — lets you re-push the Fleet Telemetry config to a
// vehicle without needing the app's own JWT (there's no easy way to grab
// that from the app anymore since the debug "copy session token" button
// was removed before App Store submission). Reads the Tesla credentials
// directly from Postgres instead.
//
// Usage: npm run tesla:resubscribe-telemetry -- <VIN> [intervalSeconds]
import { readFile } from "node:fs/promises";
import { env } from "../config/env.js";
import { prisma } from "../db/prisma.js";
import { signedCommandFetch, fleetApiFetch } from "../services/teslaClient.js";
import { getValidAccessToken } from "../services/tokenStore.js";

async function main() {
  const vin = process.argv[2];
  const intervalSeconds = Number(process.argv[3] ?? 10);
  if (!vin) {
    throw new Error("Usage: npm run tesla:resubscribe-telemetry -- <VIN> [intervalSeconds]");
  }
  if (!env.FLEET_TELEMETRY_HOSTNAME) {
    throw new Error("FLEET_TELEMETRY_HOSTNAME is not configured");
  }

  const user = await prisma.user.findFirstOrThrow();
  const token = await getValidAccessToken(user.id);
  const ca = env.FLEET_TELEMETRY_CA_FILE ? await readFile(env.FLEET_TELEMETRY_CA_FILE, "utf-8") : undefined;

  console.log(`Subscribing ${vin} to Fleet Telemetry at ${env.FLEET_TELEMETRY_HOSTNAME}:${env.FLEET_TELEMETRY_PORT}...`);
  const subscribeResult = await signedCommandFetch("/vehicles/fleet_telemetry_config", token, {
    method: "POST",
    body: JSON.stringify({
      vins: [vin],
      config: {
        hostname: env.FLEET_TELEMETRY_HOSTNAME,
        port: env.FLEET_TELEMETRY_PORT,
        ca,
        fields: {
          SentryMode: { interval_seconds: intervalSeconds },
          Soc: { interval_seconds: intervalSeconds },
        },
        alert_types: ["service"],
        exp: Math.floor(Date.now() / 1000) + 60 * 60 * 24 * 360,
      },
    }),
  });
  console.log("Subscribe response:", JSON.stringify(subscribeResult, null, 2));

  console.log("\nWaiting 15s for the vehicle to pick up the config (must be awake/online)...");
  await new Promise((resolve) => setTimeout(resolve, 15_000));

  const status = await fleetApiFetch(`/vehicles/${vin}/fleet_telemetry_config`, token);
  console.log("\nStatus (synced: true means the vehicle actually applied it):");
  console.log(JSON.stringify(status, null, 2));

  const errors = await fleetApiFetch(`/vehicles/${vin}/fleet_telemetry_errors`, token);
  console.log("\nErrors:");
  console.log(JSON.stringify(errors, null, 2));
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
