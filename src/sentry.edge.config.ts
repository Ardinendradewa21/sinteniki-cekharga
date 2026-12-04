import * as Sentry from "@sentry/nextjs";

import { sentryOptions } from "@/lib/observability/sentry-options";

// Runtime edge (saat ini tidak ada rute edge; disiapkan supaya tidak terlewat).
Sentry.init(sentryOptions());
