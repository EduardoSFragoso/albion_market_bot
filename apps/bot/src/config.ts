import type { Env, Interaction, MessageData } from './types.ts';
import { InteractionResponseType } from './common.ts';
import { t, type Locale } from './i18n.ts';
import {
  interactionUserId, localeFromDiscord, saveUserLocale,
  getUserRegion, saveUserRegion, type AodpRegion,
} from './settings.ts';

// Painel de configurações no estilo dos bots de notificação: resposta ephemeral
// com menus de seleção (idioma e região). Escolher uma opção dispara uma nova
// interação (type 3) com o custom_id da linha; re-renderizamos o próprio painel
// (type 7) com a confirmação. Novas preferências entram como novas rows.

export const CONFIG_LANG_CUSTOM_ID = 'config:lang';
export const CONFIG_REGION_CUSTOM_ID = 'config:region';
const EPHEMERAL = 64;

const REGION_LABEL_KEYS: Record<AodpRegion, string> = {
  west: 'config.regionWest',
  europe: 'config.regionEurope',
  east: 'config.regionEast',
};

export function renderConfigPanel(
  locale: Locale,
  region: AodpRegion,
  status?: { saved: boolean; kind: 'lang' | 'region' },
): MessageData {
  let description = t(locale, 'config.description');
  if (status) {
    description += status.saved
      ? status.kind === 'lang'
        ? t(locale, 'config.saved', { lang: t(locale, locale === 'pt' ? 'config.langPt' : 'config.langEn') })
        : t(locale, 'config.regionSaved', { region: t(locale, REGION_LABEL_KEYS[region]) })
      : t(locale, 'config.notSaved');
  }
  return {
    embeds: [{ title: t(locale, 'config.title'), description, color: 0x5865f2 }],
    components: [
      {
        type: 1,
        components: [
          {
            type: 3,
            custom_id: CONFIG_LANG_CUSTOM_ID,
            placeholder: t(locale, 'config.selectPlaceholder'),
            options: [
              { label: t(locale, 'config.langPt'), value: 'pt', emoji: { name: '🇧🇷' }, default: locale === 'pt' },
              { label: t(locale, 'config.langEn'), value: 'en', emoji: { name: '🇺🇸' }, default: locale === 'en' },
            ],
          },
        ],
      },
      {
        type: 1,
        components: [
          {
            type: 3,
            custom_id: CONFIG_REGION_CUSTOM_ID,
            placeholder: t(locale, 'config.regionPlaceholder'),
            options: (['west', 'europe', 'east'] as const).map((r) => ({
              label: t(locale, REGION_LABEL_KEYS[r]),
              value: r,
              default: region === r,
            })),
          },
        ],
      },
    ],
    flags: EPHEMERAL,
  };
}

/** /config: painel com o idioma e a região efetivos de quem chamou. */
export async function cmdConfig(env: Env, interaction: Interaction, locale: Locale): Promise<MessageData> {
  const region = await getUserRegion(env, interaction);
  return renderConfigPanel(locale, region);
}

/** Clique em um menu do painel: persiste e devolve o painel atualizado (type 7). */
export async function handleConfigSelect(env: Env, interaction: Interaction): Promise<Response> {
  const userId = interactionUserId(interaction);
  const customId = interaction.data?.custom_id ?? CONFIG_LANG_CUSTOM_ID;
  const value = interaction.data?.values?.[0];

  let saved = false;
  let locale: Locale;
  let region: AodpRegion;
  if (customId === CONFIG_REGION_CUSTOM_ID) {
    // Região: o painel re-renderiza no idioma efetivo de quem chamou.
    try {
      const savedLocale = await env.USER_SETTINGS?.get(`lang:${userId}`);
      locale = savedLocale === 'pt' || savedLocale === 'en'
        ? savedLocale
        : localeFromDiscord(interaction.locale);
    } catch {
      locale = localeFromDiscord(interaction.locale);
    }
    if (value === 'west' || value === 'east' || value === 'europe') {
      try {
        saved = await saveUserRegion(env, userId, value);
      } catch {
        saved = false;
      }
    }
    region = value === 'west' || value === 'east' || value === 'europe'
      ? value
      : await getUserRegion(env, interaction);
    const panel = renderConfigPanel(locale, region, value ? { saved, kind: 'region' } : undefined);
    return updateMessage(panel);
  }

  // Idioma (config:lang): a região vem do KV para marcar o default do menu.
  locale = value === 'en' || value === 'pt' ? value : localeFromDiscord(interaction.locale);
  if (value === 'pt' || value === 'en') {
    try {
      saved = await saveUserLocale(env, userId, value);
    } catch {
      saved = false;
    }
  }
  region = await getUserRegion(env, interaction);
  const panel = renderConfigPanel(locale, region, value ? { saved, kind: 'lang' } : undefined);
  return updateMessage(panel);
}

function updateMessage(panel: MessageData): Response {
  return new Response(
    JSON.stringify({ type: InteractionResponseType.UPDATE_MESSAGE, data: panel }),
    { headers: { 'content-type': 'application/json' } },
  );
}
