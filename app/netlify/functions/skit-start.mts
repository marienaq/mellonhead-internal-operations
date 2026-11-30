/* POST /api/skit { videoId }: ask Riff for the next skit round (round 1, or the next one after she sent a round back).
 * Records a job (one live writer job per video, enforced by the database) and hands it to the background worker.
 * Answers right away; the page watches the job. Runs as MQ: her sign-in token, her row rules. */
import type { Config } from '@netlify/functions';
import { asUser, bearer } from '../lib/story';
import { startSkit } from '../lib/skit';

const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

export default async (req: Request) => {
  if (req.method !== 'POST') return json(405, { error: 'POST only' });
  const token = bearer(req);
  if (!token) return json(401, { error: 'Sign in first.' });
  let body: { videoId?: unknown };
  try { body = await req.json(); } catch { return json(400, { error: 'Bad request.' }); }
  const videoId = typeof body.videoId === 'string' ? body.videoId : '';
  if (!/^[a-z0-9][a-z0-9-]{0,99}$/.test(videoId)) return json(400, { error: 'Bad video id.' });
  if (!process.env.ANTHROPIC_API_KEY) return json(503, { error: "The Anthropic key isn't set up on the server yet." });

  const sb = asUser(token);
  const { data: who, error: authErr } = await sb.auth.getUser(token);
  if (authErr || !who.user) return json(401, { error: 'Your sign-in has expired. Reload the page.' });

  const started = await startSkit(sb, videoId, async jobId => {
    const r = await fetch(new URL('/.netlify/functions/skit-worker-background', req.url), {
      method: 'POST', headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' }, body: JSON.stringify({ jobId }),
    });
    return r.status === 202;
  });
  return json(started.status, started.body);
};

export const config: Config = { path: '/api/skit' };
