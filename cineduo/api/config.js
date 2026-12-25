// Vercel serverless function: exposes the PUBLIC Supabase settings to the browser.
// Never put the service_role key here: CinéDuo does not need it at all.
export default function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  res.status(200).json({
    supabaseUrl: (process.env.SUPABASE_URL || '').replace(/\/+$/, ''),
    supabaseAnonKey: process.env.SUPABASE_ANON_KEY || '',
  });
}
