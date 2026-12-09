import type { Locale } from '../i18n';
import { t } from '../i18n';

// Guia estático das cadeias de produção (farming, animais, cooking, chopped
// fish, alquimia) — sem API; números exatos mudam com o mercado, então cada
// seção manda conferir os preços nas abas de cálculo.
const SECTIONS: { title: Parameters<typeof t>[1]; bullets: Parameters<typeof t>[1][] }[] = [
  {
    title: 'guidesFarming',
    bullets: ['guidesFarming1', 'guidesFarming2', 'guidesFarming3'],
  },
  {
    title: 'guidesAnimals',
    bullets: ['guidesAnimals1', 'guidesAnimals2', 'guidesAnimals3'],
  },
  {
    title: 'guidesCooking',
    bullets: ['guidesCooking1', 'guidesCooking2', 'guidesCooking3'],
  },
  {
    title: 'guidesChoppedFish',
    bullets: ['guidesChoppedFish1', 'guidesChoppedFish2', 'guidesChoppedFish3'],
  },
  {
    title: 'guidesAlchemy',
    bullets: ['guidesAlchemy1', 'guidesAlchemy2', 'guidesAlchemy3'],
  },
];

export default function GuidesPanel({ locale }: { locale: Locale }) {
  return (
    <div className="space-y-4">
      <p className="text-sm text-zinc-500 dark:text-zinc-400">{t(locale, 'guidesIntro')}</p>
      {SECTIONS.map((section) => (
        <section key={section.title} className="rounded-lg border border-zinc-200 bg-white p-4 dark:border-zinc-800 dark:bg-zinc-900">
          <h3 className="text-sm font-semibold text-zinc-800 dark:text-zinc-200">{t(locale, section.title)}</h3>
          <ul className="mt-2 space-y-1.5 text-sm text-zinc-600 dark:text-zinc-300">
            {section.bullets.map((bullet) => (
              <li key={bullet} className="flex gap-2">
                <span className="mt-1.5 h-1 w-1 shrink-0 rounded-full bg-amber-500" />
                <span>{t(locale, bullet)}</span>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}
