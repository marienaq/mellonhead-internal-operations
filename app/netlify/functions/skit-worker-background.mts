/* The background half of a skit round (a Netlify background function: up to 15 minutes).
 * Claims the job, asks Riff for the round, and adds it to the video. Runs as MQ with her sign-in token; the job only
 * runs once (the claim is a guarded update from 'queued'). */
import { asUser, bearer } from '../lib/story';
import { runSkit } from '../lib/skit';

export default async (req: Request) => {
  const token = bearer(req);
  let jobId = '';
  try { jobId = String(((await req.json()) as { jobId?: unknown }).jobId ?? ''); } catch { return; }
  if (!token || !/^[0-9a-f-]{36}$/.test(jobId)) return;
  await runSkit(asUser(token), jobId);
};
