import type { Env, Interaction } from './types.ts';
import type { Locale } from './i18n.ts';

// Preferências por usuário em Workers KV. O binding USER_SETTINGS é opcional:
// sem ele (dev, teste ou binding não criado), cai no idioma do Discord.

const KEY_PREFIX = 'lang:';

export function interactionUserId(interaction: Interaction): string {
  return interaction.member?.user?.id ?? interaction.user?.id ?? '';
}

export function localeFromDiscord(fallback: string | undefined): Locale {
  return (fallback ?? 'pt-BR').toLowerCase().startsWith('pt') ? 'pt' : 'en';
}

export async function getUserLocale(
  env: Env,
  interaction: Interaction,
): Promise<Locale> {
  const userId = interactionUserId(interaction);
  try {
    const saved = await env.USER_SETTINGS?.get(`${KEY_PREFIX}${userId}`);
    if (saved === 'pt' || saved === 'en') return saved;
  } catch {
    // KV fora do ar ou indisponível: segue com o fallback do Discord.
  }
  return localeFromDiscord(interaction.locale);
}

export async function saveUserLocale(env: Env, userId: string, locale: Locale): Promise<boolean> {
  if (!env.USER_SETTINGS) return false;
  await env.USER_SETTINGS.put(`${KEY_PREFIX}${userId}`, locale);
  return true;
}

// ---------- Região do AODP (west=Américas, europe=Europa, east=Ásia) ----------

const REGION_PREFIX = 'region:';
export type AodpRegion = 'west' | 'east' | 'europe';
export const DEFAULT_REGION: AodpRegion = 'west';

export async function getUserRegion(env: Env, interaction: Interaction): Promise<AodpRegion> {
  const userId = interactionUserId(interaction);
  try {
    const saved = await env.USER_SETTINGS?.get(`${REGION_PREFIX}${userId}`);
    if (saved === 'west' || saved === 'east' || saved === 'europe') return saved;
  } catch {
    // KV fora do ar: segue com a região padrão.
  }
  return DEFAULT_REGION;
}

export async function saveUserRegion(env: Env, userId: string, region: AodpRegion): Promise<boolean> {
  if (!env.USER_SETTINGS) return false;
  await env.USER_SETTINGS.put(`${REGION_PREFIX}${userId}`, region);
  return true;
}
