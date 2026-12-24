export async function download(url: string, retries = 3): Promise<Buffer> {
  let response;
  try {
    response = await fetch(url, { signal: AbortSignal.timeout(900_000) });
    if (response.ok) return Buffer.from(await response.arrayBuffer());
  } catch (error) {
    // The connection dropped: start this file again.
    if (retries === 0) throw new Error(`${url} failed`, { cause: error });
    return download(url, retries - 1);
  }
  throw new Error(`${url} answered ${response.status}`);
}
