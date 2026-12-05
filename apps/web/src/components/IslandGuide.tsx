import type { Locale } from '../i18n';
import { t } from '../i18n';

const sources = [
  { label: 'Farming guide', href: 'https://albiononline.com/news/guide-farming' },
  { label: 'Refining guide', href: 'https://albiononline.com/news/guide-refining' },
  { label: 'Laborers guide', href: 'https://albiononline.com/news/laborers-in-albion-online-a-guide' },
  { label: 'Wild Blood: island changes', href: 'https://albiononline.com/update/wild-blood' },
];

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
        <h3 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">{t(locale, 'islandPlanTitle')}</h3>
        <ol className="mt-2 list-decimal space-y-2 pl-5 text-sm text-zinc-600 dark:text-zinc-400">
          <li>{t(locale, 'islandPlanOne')}</li>
          <li>{t(locale, 'islandPlanTwo')}</li>
          <li>{t(locale, 'islandPlanThree')}</li>
          <li>{t(locale, 'islandPlanFour')}</li>
        </ol>
        <p className="mt-3 text-xs text-zinc-500 dark:text-zinc-500">{t(locale, 'islandCostNote')}</p>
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
