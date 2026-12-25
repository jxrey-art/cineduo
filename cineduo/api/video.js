// Vercel serverless function: checks that a video exists and can be embedded,
// using YouTube's free oEmbed endpoint (no API key).
export default async function handler(req, res) {
  const id = String(req.query?.id || '');
  if (!/^[A-Za-z0-9_-]{11}$/.test(id)) return res.status(400).json({ ok: false, reason: 'INVALID_URL' });
  const target = 'https://www.youtube.com/oembed?format=json&url=' + encodeURIComponent('https://www.youtube.com/watch?v=' + id);
  try {
    const answer = await fetch(target, { signal: AbortSignal.timeout(6000) });
    if (answer.status === 401 || answer.status === 403) return res.status(200).json({ ok: false, reason: 'not_embeddable' });
    if (answer.status === 400 || answer.status === 404) return res.status(200).json({ ok: false, reason: 'not_found' });
    if (!answer.ok) return res.status(200).json({ ok: false, reason: 'unavailable' });
    const data = await answer.json();
    res.setHeader('Cache-Control', 's-maxage=300');
    return res.status(200).json({ ok: true, title: String(data.title || '').slice(0, 200) });
  } catch {
    return res.status(200).json({ ok: false, reason: 'unavailable' });
  }
}
