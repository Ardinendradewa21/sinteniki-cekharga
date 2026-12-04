import * as Sentry from "@sentry/nextjs";

import { sentryOptions } from "@/lib/observability/sentry-options";

// Galat di browser (render React, skrip, navigasi). Tanpa Session Replay:
// rekaman layar bisa memuat ketikan pengguna dan memakan kuota.
Sentry.init(sentryOptions());

// Jejak navigasi antarhalaman (App Router).
export const onRouterTransitionStart = Sentry.captureRouterTransitionStart;
