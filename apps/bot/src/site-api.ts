import type { Env, ItemIndexEntry } from './types.ts';
import type { Locale } from './i18n.ts';
import { t } from './i18n.ts';
import { entryName, withEnchSuffix } from './common.ts';

// ---------- Acesso à API compartilhada do site ----------

export class ApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

export async function siteApi<T>(
  env: Env,
  path: string,
  params: Record<string, string>,
  locale: Locale = 'pt',
): Promise<T> {
  const url = `${env.SITE_URL.replace(/\/$/, '')}/api/${path}?${new URLSearchParams(params)}`;
  let res: Response;
  try {
    res = await fetch(url, { headers: { accept: 'application/json' } });
  } catch {
    throw new ApiError(t(locale, 'site.serviceUnavailable'), 503);
  }
  if (res.status !== 200) {
    if (res.status === 404) throw new ApiError(t(locale, 'site.itemNotFound'), 404);
    throw new ApiError(t(locale, 'site.serviceError'), res.status);
  }
  return (await res.json()) as T;
}

/** Busca um item: id "T4_BAG" direto; qualquer outra coisa via /api/search. */
export async function resolveItem(
  env: Env,
  text: string,
  locale: Locale = 'pt',
): Promise<{ id: string; entry?: ItemIndexEntry } | null> {
  const query = text.trim();
  if (!query) return null;
  // id "exato" no estilo Albion: T4_BAG, T6_BAG@2, @ITEMTYPE etc.
  if (/^[A-Za-z0-9_]+(@\d+)?$/.test(query) && query.includes('_')) {
    return { id: query.toUpperCase() };
  }
  const data = await siteApi<{ results: ItemIndexEntry[] }>(env, 'search', {
    q: query,
    locale,
    limit: '12',
  });
  // A API devolve o entry flat; embrulhamos para o {id, entry} que os
  // handlers esperam (entryName usa o nome no idioma do usuário).
  const entry = data.results[0];
  return entry ? { id: entry.id, entry } : null;
}

/** Nome de qualquer id (inclusive materiais) no idioma pedido. */
export function nameResolver(env: Env, locale: Locale) {
  const cache = new Map<string, string>();
  return async (id: string): Promise<string> => {
    const hit = cache.get(id);
    if (hit !== undefined) return hit;
    let name: string;
    try {
      const data = await siteApi<{ results: ItemIndexEntry[] }>(env, 'search', {
        q: id,
        locale,
        limit: '5',
      });
      const entry = data.results.find((r) => r.id === id) ?? data.results[0];
      name = entryName(entry, id, locale);
    } catch {
      name = withEnchSuffix(id, id);
    }
    cache.set(id, name);
    return name;
  };
}

// ---------- Verificação de assinatura Ed25519 ----------
