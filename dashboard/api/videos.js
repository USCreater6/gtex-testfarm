// GET /api/videos?id=<device run id>: the screen recordings of one phone run, newest test first.
// Each one comes with a link that works for 1 hour, so the browser plays it straight from R2.
import { ListObjectsV2Command, GetObjectCommand } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { guard, r2, BUCKET, fail } from '../lib/common.js';

export default async function handler(req, res) {
  if (!guard(req, res)) return;
  const id = String(req.query.id ?? '');
  if (!/^\d{1,20}$/.test(id)) return res.status(400).json({ error: 'bad id' });
  try {
    const prefix = `devices/${id}/`;
    const keys = [];
    let token;
    do {
      const out = await r2().send(new ListObjectsV2Command({ Bucket: BUCKET, Prefix: prefix, ContinuationToken: token }));
      for (const o of out.Contents ?? []) if (/\.(webm|mp4)$/.test(o.Key) && o.Size > 0) keys.push({ key: o.Key, size: o.Size });
      token = out.IsTruncated ? out.NextContinuationToken : undefined;
    } while (token && keys.length < 500);
    const videos = await Promise.all(
      keys.slice(0, 200).map(async ({ key, size }) => {
        const rest = key.slice(prefix.length).split('/');
        const device = rest[0];
        const test = rest.length > 2 ? rest[rest.length - 2].replace(/-(chrome|iphone|web|android)[\w-]*$/, '').replace(/-/g, ' ') : rest[rest.length - 1];
        const url = await getSignedUrl(r2(), new GetObjectCommand({ Bucket: BUCKET, Key: key }), { expiresIn: 3600 });
        return { device, test, size, type: key.endsWith('.mp4') ? 'video/mp4' : 'video/webm', url };
      }),
    );
    videos.sort((a, b) => a.device.localeCompare(b.device) || a.test.localeCompare(b.test));
    res.setHeader('cache-control', 'no-store');
    res.json({ videos });
  } catch (e) {
    fail(res, e);
  }
}
