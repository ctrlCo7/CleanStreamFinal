/** True when the internet is actually reachable (not just Wi-Fi connected to nothing). */
export async function isOnline(timeoutMs = 4000): Promise<boolean> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch('https://www.gstatic.com/generate_204', { method: 'GET', signal: controller.signal, cache: 'no-store' });
    return res.status === 204 || res.ok;
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}
