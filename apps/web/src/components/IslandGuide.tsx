import type { Locale } from '../i18n';
import { t } from '../i18n';

const sources = [
  { label: 'Farming guide', href: 'https://albiononline.com/news/guide-farming' },
  { label: 'Refining guide', href: 'https://albiononline.com/news/guide-refining' },
  { label: 'Laborers guide', href: 'https://albiononline.com/news/laborers-in-albion-online-a-guide' },
  { label: 'Wild Blood: island changes', href: 'https://albiononline.com/update/wild-blood' },
  { label: 'Island guide (albioncodex)', href: 'https://www.albioncodex.com/guides/albion-online-island-guide' },
];

// Valores base do jogo; podem mudar entre patches — o texto lembra de conferir.
const TIERS = [
  { tier: 1, first: '20.000', regular: '1.000.000', plots: 1, small: 0 },
  { tier: 2, first: '500.000', regular: '2.500.000', plots: 3, small: 2 },
  { tier: 3, first: '1.125.000', regular: '4.000.000', plots: 6, small: 2 },
  { tier: 4, first: '1.312.500', regular: '5.000.000', plots: 9, small: 2 },
  { tier: 5, first: '1.500.000', regular: '6.000.000', plots: 12, small: 2 },
  { tier: 6, first: '2.000.000', regular: '8.000.000', plots: 16, small: 2 },
];

const ARCHETYPES = [
  { title: 'archFocusTitle', text: 'archFocusText' },
  { title: 'archSilverTitle', text: 'archSilverText' },
  { title: 'archLaborerTitle', text: 'archLaborerText' },
  { title: 'archHybridTitle', text: 'archHybridText' },
] as const;

export default function IslandGuide({ locale }: { locale: Locale }) {
  return (
    <div className="space-y-4">
      <section className="rounded-lg border border-zinc-200 bg-white p-4 dark:border-zinc-800 dark:bg-zinc-900">
        <h2 className="text-base font-semibold text-zinc-900 dark:text-zinc-100">{t(locale, 'islandTitle')}</h2>
        <p className="mt-1 text-sm text-zinc-600 dark:text-zinc-400">{t(locale, 'islandIntro')}</p>
      </section>

      <section className="grid gap-3 md:grid-cols-2">
        <article className="rounded-lg border border-zinc-200 bg-white p-4 dark:border-zinc-800 dark:bg-zinc-900">
          <h3 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">{t(locale, 'personalIslandTitle')}</h3>
          <ul className="mt-2 list-disc space-y-2 pl-5 text-sm text-zinc-600 dark:text-zinc-400">
            <li>{t(locale, 'personalIslandUse')}</li>
            <li>{t(locale, 'personalIslandGrow')}</li>
            <li>{t(locale, 'personalIslandFarming')}</li>
          </ul>
        </article>

        <article className="rounded-lg border border-zinc-200 bg-white p-4 dark:border-zinc-800 dark:bg-zinc-900">
          <h3 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">{t(locale, 'guildIslandTitle')}</h3>
          <ul className="mt-2 list-disc space-y-2 pl-5 text-sm text-zinc-600 dark:text-zinc-400">
            <li>{t(locale, 'guildIslandUse')}</li>
            <li>{t(locale, 'guildIslandGrow')}</li>
            <li>{t(locale, 'guildIslandFarming')}</li>
          </ul>
        </article>
      </section>

      <section className="rounded-lg border border-zinc-200 bg-white p-4 dark:border-zinc-800 dark:bg-zinc-900">
        <h3 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">{t(locale, 'islandTiersTitle')}</h3>
        <p className="mt-1 text-sm text-zinc-600 dark:text-zinc-400">{t(locale, 'islandTiersIntro')}</p>
        <div className="mt-3 overflow-x-auto rounded-lg border border-zinc-200 dark:border-zinc-800">
          <table className="w-full table-fixed text-sm">
            <thead>
              <tr className="border-b border-zinc-200 bg-zinc-50 text-left text-xs uppercase tracking-wide text-zinc-500 dark:border-zinc-800 dark:bg-zinc-900/60 dark:text-zinc-400">
                <th className="w-[12%] px-3 py-2">Tier</th>
                <th className="w-[34%] px-3 py-2">{t(locale, 'islandTierFirst')}</th>
                <th className="w-[28%] px-3 py-2">{t(locale, 'islandTierRegular')}</th>
                <th className="w-[26%] px-3 py-2">{t(locale, 'islandTierPlots')}</th>
              </tr>
            </thead>
            <tbody>
              {TIERS.map((row) => (
                <tr key={row.tier} className="border-b border-zinc-100 last:border-0 dark:border-zinc-800/60">
                  <td className="px-3 py-2 font-semibold text-zinc-800 dark:text-zinc-200">T{row.tier}</td>
                  <td className="px-3 py-2 tabular-nums text-zinc-600 dark:text-zinc-300">{row.first}</td>
                  <td className="px-3 py-2 tabular-nums text-zinc-600 dark:text-zinc-300">{row.regular}</td>
                  <td className="px-3 py-2 text-zinc-600 dark:text-zinc-300">{row.small ? t(locale, 'islandPlotsValue').replace('{n}', String(row.plots)).replace('{s}', String(row.small)) : String(row.plots)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="mt-2 text-xs text-zinc-500 dark:text-zinc-500">{t(locale, 'islandTiersNote')}</p>
        <p className="mt-2 text-sm text-zinc-600 dark:text-zinc-400">
          <strong className="text-zinc-800 dark:text-zinc-200">{t(locale, 'islandCityTiedTitle')}</strong>{' '}
          {t(locale, 'islandCityTiedText')}
        </p>
      </section>

      <section className="rounded-lg border border-zinc-200 bg-white p-4 dark:border-zinc-800 dark:bg-zinc-900">
        <h3 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">{t(locale, 'islandArchetypesTitle')}</h3>
        <div className="mt-3 grid gap-3 md:grid-cols-2">
          {ARCHETYPES.map((arch) => (
            <article key={arch.title} className="rounded-lg border border-zinc-200 p-3 dark:border-zinc-800">
              <h4 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">{t(locale, arch.title)}</h4>
              <p className="mt-1 text-sm text-zinc-600 dark:text-zinc-400">{t(locale, arch.text)}</p>
            </article>
          ))}
        </div>
      </section>

      <section className="rounded-lg border border-zinc-200 bg-white p-4 dark:border-zinc-800 dark:bg-zinc-900">
        <h3 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">{t(locale, 'islandLaborersTitle')}</h3>
        <ul className="mt-2 list-disc space-y-2 pl-5 text-sm text-zinc-600 dark:text-zinc-400">
          <li>{t(locale, 'laborerJournals')}</li>
          <li>{t(locale, 'laborerHappiness')}</li>
          <li>{t(locale, 'laborerCapacity')}</li>
          <li>{t(locale, 'laborerSevenDays')}</li>
        </ul>
      </section>

      <section className="rounded-lg border border-zinc-200 bg-white p-4 dark:border-zinc-800 dark:bg-zinc-900">
        <h3 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">{t(locale, 'islandFirstTitle')}</h3>
        <ol className="mt-2 list-decimal space-y-2 pl-5 text-sm text-zinc-600 dark:text-zinc-400">
          <li>{t(locale, 'islandStepOne')}</li>
          <li>{t(locale, 'islandStepTwo')}</li>
          <li>{t(locale, 'islandStepThree')}</li>
          <li>{t(locale, 'islandStepFour')}</li>
          <li>{t(locale, 'islandStepFive')}</li>
        </ol>
      </section>

      <section className="rounded-lg border border-zinc-200 bg-white p-4 dark:border-zinc-800 dark:bg-zinc-900">
        <h3 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">{t(locale, 'islandPlanTitle')}</h3>
        <ol className="mt-2 list-decimal space-y-2 pl-5 text-sm text-zinc-600 dark:text-zinc-400">
          <li>{t(locale, 'islandPlanOne')}</li>
          <li>{t(locale, 'islandPlanTwo')}</li>
          <li>{t(locale, 'islandPlanThree')}</li>
          <li>{t(locale, 'islandPlanFour')}</li>
        </ol>
        <p className="mt-3 text-xs text-zinc-500 dark:text-zinc-500">{t(locale, 'islandCostNote')}</p>
        <p className="mt-2 text-xs text-zinc-500 dark:text-zinc-500">{t(locale, 'islandHideoutNote')}</p>
        <div className="mt-3 flex flex-wrap gap-x-4 gap-y-2 text-xs">
          {sources.map((source) => (
            <a key={source.href} href={source.href} target="_blank" rel="noreferrer" className="text-sky-700 underline dark:text-sky-400">
              {source.label}
            </a>
          ))}
        </div>
      </section>
    </div>
  );
}
