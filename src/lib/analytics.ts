export type AnalyticsPoint = { label: string; value: number };

export type BucketAnalytics =
  | { status: 'unconfigured' | 'unauthorized' | 'unavailable' }
  | {
      status: 'ready';
      from: string;
      to: string;
      operations: AnalyticsPoint[];
      storage: AnalyticsPoint[];
      downloads: AnalyticsPoint[];
      uploads: AnalyticsPoint[];
    };
