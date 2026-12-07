import type { Env, Interaction } from './types.ts';
import { InteractionResponseType, reply } from './common.ts';
import { readInteractionBody, verifyDiscordSignature } from './discord-security.ts';
import type { Locale } from './i18n.ts';
import { t } from './i18n.ts';
import { ApiError } from './site-api.ts';
import { getUserLocale, getUserRegion } from './settings.ts';
import { CONFIG_LANG_CUSTOM_ID, CONFIG_REGION_CUSTOM_ID, cmdConfig, handleConfigSelect } from './config.ts';
import { cmdCraft } from './craft.ts';
import { cmdDiarios } from './journals.ts';
import { cmdEncantamento } from './enchant.ts';
import { cmdFaccao } from './faccao.ts';
import { cmdFundicao } from './foundry.ts';
import { cmdLucro } from './profit.ts';
import { cmdOportunidades } from './opportunities.ts';
import { cmdPreco } from './prices.ts';
import { cmdTransmutar } from './transmute.ts';
import { followupEdit } from './interaction-followup.ts';

// Dispatcher fino: valida o envelope do Discord e delega cada comando ao seu
// módulo. Idioma e região vêm do KV por usuário (via /config) e caem para o
// idioma do cliente Discord / região padrão quando não há preferência salva.

export default {
  async fetch(request: Request, env: Env, ctx: { waitUntil: (p: Promise<unknown>) => void }): Promise<Response> {
    if (request.method === 'GET') {
      return new Response('albion-market-bot online', { status: 200 });
    }
    if (request.method !== 'POST') {
      return new Response('method not allowed', { status: 405 });
    }

    let rawBody: string | null;
    try {
      rawBody = await readInteractionBody(request);
    } catch {
      return new Response('invalid body', { status: 400 });
    }
    if (rawBody === null) return new Response('payload too large', { status: 413 });

    let valid = false;
    try {
      valid = await verifyDiscordSignature(env, request, rawBody);
    } catch {
      valid = false;
    }
    if (!valid) return new Response('invalid signature', { status: 401 });

    let interaction: Interaction;
    try {
      interaction = JSON.parse(rawBody) as Interaction;
    } catch {
      return new Response('invalid JSON', { status: 400 });
    }

    if (interaction.type === 1) {
      return new Response(JSON.stringify({ type: InteractionResponseType.PONG }), {
        headers: { 'content-type': 'application/json' },
      });
    }

    // Componentes do painel de configuração (menus de idioma e região).
    if (
      interaction.type === 3 &&
      (interaction.data?.custom_id === CONFIG_LANG_CUSTOM_ID || interaction.data?.custom_id === CONFIG_REGION_CUSTOM_ID)
    ) {
      return handleConfigSelect(env, interaction);
    }

    if (interaction.type === 2 && interaction.data) {
      const locale = await getUserLocale(env, interaction);
      const region = await getUserRegion(env, interaction);
      const options = interaction.data.options;
      try {
        switch (interaction.data.name) {
          case 'preco': return reply(await cmdPreco(env, options, locale, region));
          case 'craft': return reply(await cmdCraft(env, options, locale, region));
          case 'diarios': return reply(await cmdDiarios(env, options, locale, region));
          case 'encantamento': return reply(await cmdEncantamento(env, options, locale, region));
          case 'fundicao': return reply(await cmdFundicao(env, options, locale, region));
          case 'faccao': return reply(await cmdFaccao(env, options, locale, region));
          case 'lucro': return reply(await cmdLucro(env, options, locale, region));
          case 'transmutar': return reply(await cmdTransmutar(env, options, locale, region));
          case 'oportunidades':
            ctx.waitUntil(
              cmdOportunidades(env, options, locale, region)
                .then((msg) => followupEdit(interaction, msg))
                .catch((err) => followupEdit(interaction, {
                  content: t(locale, 'common.apiError', {
                    detail: err instanceof ApiError ? err.message : t(locale, 'bot.unexpectedError'),
                  }),
                })),
            );
            return new Response(JSON.stringify({ type: InteractionResponseType.DEFERRED_CHANNEL_MESSAGE_WITH_SOURCE }), {
              headers: { 'content-type': 'application/json' },
            });
          case 'config': return reply(await cmdConfig(env, interaction, locale));
          default:
            return reply({ content: t(locale, 'bot.unknownCommand', { name: interaction.data.name ?? '' }) });
        }
      } catch (err) {
        const detail = err instanceof ApiError ? err.message : t(locale, 'bot.unexpectedError');
        return reply({ content: t(locale, 'common.apiError', { detail }) });
      }
    }

    return new Response(JSON.stringify({ type: InteractionResponseType.PONG }), {
      headers: { 'content-type': 'application/json' },
    });
  },
};
