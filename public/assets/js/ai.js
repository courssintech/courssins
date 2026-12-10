import { supabase } from './supabase.js';
import { CONFIG } from './config.js';

export function newAiRequestId() {
  return crypto.randomUUID();
}

/* The gateway at /functions/v1/groq-ai now routes to Groq and/or Google Gemini (see README). The function path is unchanged so existing deployments keep working. */
export async function requestAi({ action, input, context = '', course_id = '', assignment_id = '', submission_id = '' }) {
  if (!supabase || !CONFIG.SUPABASE_URL) throw new Error('The AI service is not connected.');
  const { data: { session } } = await supabase.auth.getSession();
  if (!session?.access_token) throw new Error('Sign in to use the learning assistant.');
  let response;
  try {
    response = await fetch(`${CONFIG.SUPABASE_URL}/functions/v1/groq-ai`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session.access_token}`, apikey: CONFIG.SUPABASE_ANON_KEY },
      body: JSON.stringify({ action, input, context, course_id, assignment_id, submission_id, request_id: newAiRequestId() }),
    });
  } catch {
    throw new Error('The AI gateway could not be reached. Check the Edge Function deployment and allowed site origin.');
  }
  let payload;
  try { payload = await response.json(); } catch { throw new Error('The AI service returned an unreadable response.'); }
  if (!response.ok) throw new Error('The AI service is temporarily unavailable.');
  return payload;
}

// Backwards-compatible name used across the dashboards.
export const requestGroqAi = requestAi;
