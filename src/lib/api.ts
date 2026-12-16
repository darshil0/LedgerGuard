export async function readJsonResponse<T>(response: Response): Promise<T> {
  const contentType = response.headers.get('content-type') ?? '';
  const text = await response.text();

  if (!text.trim()) {
    if (!response.ok) {
      throw new Error(`Request failed with HTTP ${response.status}.`);
    }
    return {} as T;
  }

  try {
    return JSON.parse(text) as T;
  } catch {
    if (contentType.toLowerCase().includes('text/html') || text.trimStart().startsWith('<')) {
      throw new Error(
        `Proxy or server returned an unexpected HTML page (HTTP ${response.status}).`
      );
    }
    throw new Error(
      `Server returned a non-JSON response (HTTP ${response.status}).`
    );
  }
}
