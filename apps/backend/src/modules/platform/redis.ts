import { Redis } from 'ioredis';
import { config } from '../../config.js';

let client: Redis | undefined;
export const redis = () => (client ??= new Redis(config().REDIS_URL, { maxRetriesPerRequest: 2, lazyConnect: false }));
export async function closeRedis() {
  await client?.quit();
  client = undefined;
}
