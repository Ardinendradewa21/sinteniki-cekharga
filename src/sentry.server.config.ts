import * as Sentry from "@sentry/nextjs";

import { sentryOptions } from "@/lib/observability/sentry-options";

// Galat di server Node (Server Component, Server Action, Route Handler, cron).
Sentry.init(sentryOptions());
