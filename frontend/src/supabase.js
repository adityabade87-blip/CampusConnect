import { createClient } from '@supabase/supabase-js';

const url = import.meta.env.VITE_SUPABASE_URL;
const key = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY;
const configErrors = [];
if (!url?.trim()) configErrors.push('VITE_SUPABASE_URL');
if (!key?.trim()) configErrors.push('VITE_SUPABASE_PUBLISHABLE_KEY');

if (url?.trim()) {
  try {
    const parsedUrl = new URL(url);
    if (parsedUrl.protocol !== 'https:') configErrors.push('VITE_SUPABASE_URL must use HTTPS');
  } catch {
    configErrors.push('VITE_SUPABASE_URL must be a valid absolute URL');
  }
}

export const supabaseConfigError = configErrors.length
  ? `Configure ${configErrors.join(' and ')} in frontend/.env, then restart the Vite server.`
  : '';

export const supabase = supabaseConfigError ? null : createClient(url, key, {
  auth: { flowType: 'pkce', autoRefreshToken: true, persistSession: true, detectSessionInUrl: true, storage: window.sessionStorage },
});
