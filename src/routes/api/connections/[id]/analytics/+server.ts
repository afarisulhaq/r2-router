import { error, json } from '@sveltejs/kit';
import { authorizeConnection } from '$lib/server/access';
import type { AnalyticsPoint, BucketAnalytics } from '$lib/analytics';
import type { RequestHandler } from './$types';

const query = `query BucketAnalytics($account: string!, $bucket: string!, $from: Time!, $to: Time!) {
  viewer {
    accounts(filter: { accountTag: $account }) {
      operations: r2OperationsAdaptiveGroups(limit: 100, filter: { bucketName: $bucket, datetime_geq: $from, datetime_leq: $to }) {
        sum { requests }
        dimensions { actionType }
      }
      storage: r2StorageAdaptiveGroups(limit: 10000, filter: { bucketName: $bucket, datetime_geq: $from, datetime_leq: $to }, orderBy: [datetime_DESC]) {
        max { payloadSize }
        dimensions { datetime }
      }
      bandwidth: r2BandwidthUsageAdaptiveGroups(limit: 1000, filter: { bucketName: $bucket, datetime_geq: $from, datetime_lt: $to }, orderBy: [datetimeHour_ASC]) {
        sum { bytesUpload bytesDownload }
        dimensions { datetimeHour }
      }
    }
  }
}`;

type Dataset = {
  operations: { sum: { requests: number }; dimensions: { actionType: string } }[];
  storage: { max: { payloadSize: number }; dimensions: { datetime: string } }[];
  bandwidth: { sum: { bytesUpload: number; bytesDownload: number }; dimensions: { datetimeHour: string } }[];
};

function points(values: Map<string, number>): AnalyticsPoint[] {
  return [...values].sort(([left], [right]) => left.localeCompare(right)).map(([label, value]) => ({ label, value }));
}

function summarize(dataset: Dataset) {
  const storage = new Map<string, number>();
  const downloads = new Map<string, number>();
  const uploads = new Map<string, number>();
  for (const { dimensions, max } of dataset.storage) {
    const day = dimensions.datetime.slice(0, 10);
    if (!storage.has(day)) storage.set(day, max.payloadSize);
  }
  for (const { dimensions, sum } of dataset.bandwidth) {
    const day = dimensions.datetimeHour.slice(0, 10);
    downloads.set(day, (downloads.get(day) ?? 0) + sum.bytesDownload);
    uploads.set(day, (uploads.get(day) ?? 0) + sum.bytesUpload);
  }
  return {
    operations: dataset.operations.map(({ dimensions, sum }) => ({ label: dimensions.actionType, value: sum.requests }))
      .sort((left, right) => right.value - left.value),
    storage: points(storage),
    downloads: points(downloads),
    uploads: points(uploads)
  };
}

function result(state: BucketAnalytics) {
  return json(state);
}

export const GET: RequestHandler = async event => {
  const { settings, connection } = await authorizeConnection(event);
  const days = event.url.searchParams.get('days') ?? '7';
  if (!['1', '7', '30'].includes(days)) throw error(400, 'Rentang Analytics tidak valid.');
  const token = settings.CLOUDFLARE_ANALYTICS_TOKEN?.trim();
  if (!token) return result({ status: 'unconfigured' });

  const now = Date.now();
  const to = new Date(now).toISOString();
  const from = new Date(now - Number(days) * 86_400_000).toISOString();
  const bucket = connection.jurisdiction ? `${connection.jurisdiction}_${connection.bucket}` : connection.bucket;
  try {
    const response = await fetch('https://api.cloudflare.com/client/v4/graphql', {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ query, variables: { account: connection.account_id, bucket, from, to } }),
      signal: AbortSignal.timeout(10_000)
    });
    if (response.status === 401 || response.status === 403) return result({ status: 'unauthorized' });
    if (!response.ok) return result({ status: 'unavailable' });
    const payload = await response.json() as { data?: { viewer?: { accounts?: Dataset[] } }; errors?: { message?: string }[] };
    if (payload.errors?.length) {
      const denied = payload.errors.some(({ message }) => /unauthori[sz]ed|not authori[sz]ed|forbidden|invalid access token/i.test(message ?? ''));
      return result({ status: denied ? 'unauthorized' : 'unavailable' });
    }
    const accounts = payload.data?.viewer?.accounts;
    if (!accounts) return result({ status: 'unavailable' });
    if (!accounts.length) return result({ status: 'unauthorized' });
    return result({ status: 'ready', from, to, ...summarize(accounts[0]) });
  } catch {
    return result({ status: 'unavailable' });
  }
};
