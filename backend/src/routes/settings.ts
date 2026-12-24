import type { FastifyInstance } from "fastify";
import type { Prisma } from "@prisma/client";
import { z } from "zod";
import { env } from "../config/env.js";
import { prisma } from "../db/prisma.js";
import { authenticate } from "../middleware/authenticate.js";

const SENTRY_AUTO_ACTIONS = ["none", "honk", "flash", "lock"] as const;
const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;

function daysToString(days: number[]): string {
  return days.join(",");
}

function daysFromString(value: string): number[] {
  return value
    .split(",")
    .map((part) => Number(part))
    .filter((day) => Number.isInteger(day));
}

function scheduleResponse(user: {
  sentryScheduleEnabled: boolean;
  sentryScheduleStart: string;
  sentryScheduleEnd: string;
  sentryScheduleDays: string;
  sentryScheduleTimezone: string;
}) {
  return {
    enabled: user.sentryScheduleEnabled,
    start: user.sentryScheduleStart,
    end: user.sentryScheduleEnd,
    days: daysFromString(user.sentryScheduleDays),
    timezone: user.sentryScheduleTimezone,
  };
}

export async function settingsRoutes(app: FastifyInstance) {
  app.addHook("preHandler", authenticate);

  app.get("/settings", async (request) => {
    const user = await prisma.user.findUniqueOrThrow({ where: { id: request.userId! } });
    return {
      sentryAutoAction: user.sentryAutoAction,
      sentrySchedule: scheduleResponse(user),
      isPremium: user.subscriptionStatus === "premium",
    };
  });

  const updateSettingsBody = z.object({
    sentryAutoAction: z.enum(SENTRY_AUTO_ACTIONS).optional(),
    // Sent as one unit (not individually optional fields) — the app always
    // writes the whole schedule together when the user changes any part of
    // it. Applied server-side, see src/scheduler/sentrySchedule.ts.
    sentrySchedule: z
      .object({
        enabled: z.boolean(),
        start: z.string().regex(HHMM),
        end: z.string().regex(HHMM),
        days: z.array(z.number().int().min(1).max(7)).min(1),
        timezone: z.string().min(1),
      })
      .optional(),
  });
  app.patch("/settings", async (request, reply) => {
    const body = updateSettingsBody.parse(request.body);

    // Auto-action (honk/flash/lock on detection) is Premium-only — "none"
    // stays free for everyone. Checked here (not just hinted at in the
    // app's UI) since the client-side check is trivially bypassable.
    if (env.PREMIUM_GATING_ENABLED && body.sentryAutoAction !== undefined && body.sentryAutoAction !== "none") {
      const user = await prisma.user.findUniqueOrThrow({ where: { id: request.userId! } });
      if (user.subscriptionStatus !== "premium") {
        return reply.code(403).send({ error: "premium_required" });
      }
    }

    const data: Prisma.UserUpdateInput = {};
    if (body.sentryAutoAction !== undefined) data.sentryAutoAction = body.sentryAutoAction;
    if (body.sentrySchedule) {
      data.sentryScheduleEnabled = body.sentrySchedule.enabled;
      data.sentryScheduleStart = body.sentrySchedule.start;
      data.sentryScheduleEnd = body.sentrySchedule.end;
      data.sentryScheduleDays = daysToString(body.sentrySchedule.days);
      data.sentryScheduleTimezone = body.sentrySchedule.timezone;
    }
    const user = await prisma.user.update({ where: { id: request.userId! }, data });
    return {
      sentryAutoAction: user.sentryAutoAction,
      sentrySchedule: scheduleResponse(user),
      isPremium: user.subscriptionStatus === "premium",
    };
  });

  // Registered by the app once the user grants notification permission
  // (see PushNotificationManager). Re-sent on every launch since APNs
  // tokens can rotate; a plain upsert-by-write is simplest here.
  const deviceTokenBody = z.object({ token: z.string().min(1) });
  app.post("/settings/device-token", async (request) => {
    const { token } = deviceTokenBody.parse(request.body);
    await prisma.user.update({ where: { id: request.userId! }, data: { pushToken: token } });
    return {};
  });
}
