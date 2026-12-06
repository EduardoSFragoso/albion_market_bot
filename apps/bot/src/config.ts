import type { Env, Interaction, MessageData } from './types.ts';
import { InteractionResponseType } from './common.ts';
import { t, type Locale } from './i18n.ts';
import { interactionUserId, localeFromDiscord, saveUserLocale } from './settings.ts';

// Painel de configurações no estilo dos bots de notificação: resposta ephemeral
// com um menu de seleção. Escolher uma opção dispara uma nova interação (type 3)
// com custom_id "config:lang"; re-renderizamos o próprio painel (type 7) com a
// confirmação. Novas preferências entram como novas linhas/rows deste painel.

export const CONFIG_LANG_CUSTOM_ID = 'config:lang';
const EPHEMERAL = 64;

export function renderConfigPanel(locale: Locale, status?: { saved: boolean }): MessageData {
  const description = t(locale, 'config.description') +
    (status ? t(locale, status.saved ? 'config.saved' : 'config.notSaved', {
      lang: t(locale, locale === 'pt' ? 'config.langPt' : 'config.langEn'),
    }) : '');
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
    ],
    flags: EPHEMERAL,
  };
}

/** /config: painel com o idioma efetivo atual (salvo ou o do Discord). */
export async function cmdConfig(env: Env, interaction: Interaction): Promise<MessageData> {
  let locale: Locale;
  try {
    const saved = await env.USER_SETTINGS?.get(`lang:${interactionUserId(interaction)}`);
    if (saved === 'pt' || saved === 'en') locale = saved;
    else locale = localeFromDiscord(interaction.locale);
  } catch {
    locale = localeFromDiscord(interaction.locale);
  }
  return renderConfigPanel(locale);
}

/** Clique no menu de idioma: persiste e devolve o painel atualizado (type 7). */
export async function handleConfigSelect(env: Env, interaction: Interaction): Promise<Response> {
  const userId = interactionUserId(interaction);
  const value = interaction.data?.values?.[0];
  const locale: Locale = value === 'en' || value === 'pt' ? value : localeFromDiscord(interaction.locale);

  let saved = false;
  if (value === 'pt' || value === 'en') {
    try {
      saved = await saveUserLocale(env, userId, value);
    } catch {
      saved = false;
    }
  }
  const panel = renderConfigPanel(locale, value === 'pt' || value === 'en' ? { saved } : undefined);
  return new Response(
    JSON.stringify({ type: InteractionResponseType.UPDATE_MESSAGE, data: panel }),
    { headers: { 'content-type': 'application/json' } },
  );
}
