import type { Locale } from '../i18n';
import { t } from '../i18n';

const sources = [
  { label: 'Farming guide', href: 'https://albiononline.com/news/guide-farming' },
  { label: 'Refining guide', href: 'https://albiononline.com/news/guide-refining' },
  { label: 'Laborers guide', href: 'https://albiononline.com/news/laborers-in-albion-online-a-guide' },
  { label: 'Island guide: costs & upgrades (Albion Free Market)', href: 'https://albionfreemarket.com/articles/view/albion-online-island-guide-cost-upgrades-what-to-build-and-profit' },
  { label: 'Island guide (albioncodex)', href: 'https://www.albioncodex.com/guides/albion-online-island-guide' },
];

const numFmt = (locale: Locale, n: number) =>
  new Intl.NumberFormat(locale === 'pt' ? 'pt-BR' : 'en-US').format(n);
const pctFmt = (locale: Locale, n: number) =>
  new Intl.NumberFormat(locale === 'pt' ? 'pt-BR' : 'en-US', { minimumFractionDigits: 1 }).format(n);

// Custos de upgrade e terrenos por nível — dados do jogo, via guia do Albion Free Market.
// Podem mudar entre patches; o texto lembra de conferir.
const LEVELS = [
  { level: 1, cost: 18_750, build: 1, small: 0, farm: 0 },
  { level: 2, cost: 56_250, build: 2, small: 2, farm: 1 },
  { level: 3, cost: 187_500, build: 4, small: 2, farm: 2 },
  { level: 4, cost: 562_500, build: 6, small: 2, farm: 3 },
  { level: 5, cost: 1_875_000, build: 8, small: 2, farm: 4 },
  { level: 6, cost: 3_750_000, build: 11, small: 2, farm: 5 },
];

const FARM_BUILDINGS = [
  { name: 'farmBuildFarm', grows: 'farmGrowFarm', slots: 9, materials: '15 Rough Logs · 15 Rough Stone' },
  { name: 'farmBuildHerb', grows: 'farmGrowHerb', slots: 9, materials: '25 Rough Logs · 25 Rough Stone · 25 Birch Planks · 25 Limestone Blocks' },
  { name: 'farmBuildPasture', grows: 'farmGrowPasture', slots: 9, materials: '30 Rough Logs · 30 Rough Stone · 30 Chestnut Planks · 30 Sandstone Blocks' },
  { name: 'farmBuildKennel', grows: 'farmGrowKennel', slots: 4, materials: '50 Bloodoak Logs · 50 Slate · 10 Runite Steel Bars' },
] as const;

const HOUSES = [
  { name: 'houseT2', laborers: 1, furniture: 5, materials: '30 Rough Logs · 3 Rough Stone · 180 Limestone Blocks' },
  { name: 'houseT3', laborers: 2, furniture: 7, materials: '60 Rough Logs · 6 Rough Stone · 180 Sandstone Blocks' },
  { name: 'houseT4', laborers: 2, furniture: 10, materials: '120 Rough Logs · 12 Rough Stone · 180 Travertine Blocks' },
  { name: 'houseT5', laborers: 3, furniture: 14, materials: '240 Rough Logs · 24 Rough Stone · 180 Granite Blocks' },
  { name: 'houseT6', laborers: 3, furniture: 14, materials: '480 Rough Logs · 48 Rough Stone · 180 Slate Blocks' },
  { name: 'houseT7', laborers: 3, furniture: 14, materials: '960 Rough Logs · 96 Rough Stone · 180 Basalt Blocks' },
  { name: 'houseT8', laborers: 3, furniture: 14, materials: '1,920 Rough Logs · 192 Rough Stone · 180 Marble Blocks' },
] as const;

// Nomes de itens do jogo em inglês (iguais nos dois idiomas).
const CITY_BONUS = [
  { city: 'Bridgewatch', items: "Beans, Goat's Milk, Dragon Teasel, Bundle of Corn" },
  { city: 'Caerleon', items: 'Brightleaf Comfrey, Dragon Teasel, Firetouched Mullein' },
  { city: 'Fort Sterling', items: "Hen Eggs, Turnips, Sheep's Milk, Ghoul Yarrow" },
  { city: 'Lymhurst', items: 'Carrots, Crenellated Burdock, Goose Eggs, Pumpkin' },
  { city: 'Martlock', items: "Sheaf of Wheat, Potatoes, Elusive Foxglove, Cow's Milk" },
  { city: 'Thetford', items: 'Arcane Agaric, Cabbage, Firetouched Mullein' },
  { city: 'Brecilien', items: 'Every Farm crop: Carrots, Beans, Sheaf of Wheat, Turnips, Cabbage, Potatoes, Bundle of Corn, Pumpkin' },
];

// Exemplo do artigo do AFM: fibra em Lymhurst, sem taxa de uso.
const REFINE_ROWS = [
  { scenario: 'refineRowIsland', bonus: 40, ret: 28.6 },
  { scenario: 'refineRowCity', bonus: 58, ret: 36.7 },
  { scenario: 'refineRowIslandFocus', bonus: 99, ret: 49.7 },
  { scenario: 'refineRowCityFocus', bonus: 117, ret: 53.9 },
] as const;

const ARCHETYPES = [
  {
    title: 'archFocusTitle',
    text: 'archFocusText',
    pros: ['archFocusPro1', 'archFocusPro2', 'archFocusPro3'],
    cons: ['archFocusCon1', 'archFocusCon2'],
  },
  {
    title: 'archSilverTitle',
    text: 'archSilverText',
    pros: ['archSilverPro1', 'archSilverPro2', 'archSilverPro3'],
    cons: ['archSilverCon1', 'archSilverCon2'],
  },
  {
    title: 'archLaborerTitle',
    text: 'archLaborerText',
    pros: ['archLaborerPro1', 'archLaborerPro2', 'archLaborerPro3'],
    cons: ['archLaborerCon1', 'archLaborerCon2'],
  },
  {
    title: 'archHybridTitle',
    text: 'archHybridText',
    pros: ['archHybridPro1', 'archHybridPro2', 'archHybridPro3'],
    cons: ['archHybridCon1', 'archHybridCon2'],
  },
] as const;

const RANKING = ['profitOne', 'profitTwo', 'profitThree', 'profitFour'] as const;

const th = 'px-3 py-2 text-left text-xs uppercase tracking-wide text-zinc-500 dark:text-zinc-400';
const td = 'px-3 py-2 text-zinc-600 dark:text-zinc-300';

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
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-zinc-200 bg-zinc-50 dark:border-zinc-800 dark:bg-zinc-900/60">
                <th className={th}>{t(locale, 'islandTierLevel')}</th>
                <th className={th}>{t(locale, 'islandTierCost')}</th>
                <th className={th}>{t(locale, 'islandTierBuild')}</th>
                <th className={th}>{t(locale, 'islandTierSmall')}</th>
                <th className={th}>{t(locale, 'islandTierFarm')}</th>
              </tr>
            </thead>
            <tbody>
              {LEVELS.map((row) => (
                <tr key={row.level} className="border-b border-zinc-100 last:border-0 dark:border-zinc-800/60">
                  <td className="px-3 py-2 font-semibold text-zinc-800 dark:text-zinc-200">{row.level}</td>
                  <td className={`${td} tabular-nums`}>{numFmt(locale, row.cost)}</td>
                  <td className={`${td} tabular-nums`}>{row.build}</td>
                  <td className={`${td} tabular-nums`}>{row.small}</td>
                  <td className={`${td} tabular-nums`}>{row.farm}</td>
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
        <h3 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">{t(locale, 'islandMaterialsTitle')}</h3>
        <p className="mt-1 text-sm text-zinc-600 dark:text-zinc-400">{t(locale, 'islandMaterialsIntro')}</p>
        <div className="mt-3 overflow-x-auto rounded-lg border border-zinc-200 dark:border-zinc-800">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-zinc-200 bg-zinc-50 dark:border-zinc-800 dark:bg-zinc-900/60">
                <th className={th}>{t(locale, 'matColName')}</th>
                <th className={th}>{t(locale, 'matColGrows')}</th>
                <th className={th}>{t(locale, 'matColSlots')}</th>
                <th className={th}>{t(locale, 'matColCost')}</th>
              </tr>
            </thead>
            <tbody>
              {FARM_BUILDINGS.map((row) => (
                <tr key={row.name} className="border-b border-zinc-100 last:border-0 dark:border-zinc-800/60">
                  <td className="px-3 py-2 font-semibold text-zinc-800 dark:text-zinc-200">{t(locale, row.name)}</td>
                  <td className={td}>{t(locale, row.grows)}</td>
                  <td className={`${td} tabular-nums`}>{row.slots}</td>
                  <td className={td}>{row.materials}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="mt-4 overflow-x-auto rounded-lg border border-zinc-200 dark:border-zinc-800">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-zinc-200 bg-zinc-50 dark:border-zinc-800 dark:bg-zinc-900/60">
                <th className={th}>{t(locale, 'matColName')}</th>
                <th className={th}>{t(locale, 'houseColLaborers')}</th>
                <th className={th}>{t(locale, 'houseColFurniture')}</th>
                <th className={th}>{t(locale, 'matColCost')}</th>
              </tr>
            </thead>
            <tbody>
              {HOUSES.map((row) => (
                <tr key={row.name} className="border-b border-zinc-100 last:border-0 dark:border-zinc-800/60">
                  <td className="px-3 py-2 font-semibold text-zinc-800 dark:text-zinc-200">{t(locale, row.name)}</td>
                  <td className={`${td} tabular-nums`}>{row.laborers}</td>
                  <td className={`${td} tabular-nums`}>{row.furniture}</td>
                  <td className={td}>{row.materials}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="mt-2 text-xs text-zinc-500 dark:text-zinc-500">{t(locale, 'houseNote')}</p>
      </section>

      <section className="rounded-lg border border-zinc-200 bg-white p-4 dark:border-zinc-800 dark:bg-zinc-900">
        <h3 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">{t(locale, 'cityBonusTitle')}</h3>
        <p className="mt-1 text-sm text-zinc-600 dark:text-zinc-400">{t(locale, 'cityBonusIntro')}</p>
        <div className="mt-3 overflow-x-auto rounded-lg border border-zinc-200 dark:border-zinc-800">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-zinc-200 bg-zinc-50 dark:border-zinc-800 dark:bg-zinc-900/60">
                <th className={th}>{t(locale, 'city')}</th>
                <th className={th}>+10%</th>
              </tr>
            </thead>
            <tbody>
              {CITY_BONUS.map((row) => (
                <tr key={row.city} className="border-b border-zinc-100 last:border-0 dark:border-zinc-800/60">
                  <td className="px-3 py-2 font-semibold text-zinc-800 dark:text-zinc-200">{row.city}</td>
                  <td className={td}>{row.items}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className="rounded-lg border border-zinc-200 bg-white p-4 dark:border-zinc-800 dark:bg-zinc-900">
        <h3 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">{t(locale, 'islandRefineTitle')}</h3>
        <p className="mt-1 text-sm text-zinc-600 dark:text-zinc-400">{t(locale, 'islandRefineIntro')}</p>
        <div className="mt-3 overflow-x-auto rounded-lg border border-zinc-200 dark:border-zinc-800">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-zinc-200 bg-zinc-50 dark:border-zinc-800 dark:bg-zinc-900/60">
                <th className={th}>{t(locale, 'islandRefineScenario')}</th>
                <th className={th}>{t(locale, 'islandRefineBonus')}</th>
                <th className={th}>{t(locale, 'islandRefineReturn')}</th>
              </tr>
            </thead>
            <tbody>
              {REFINE_ROWS.map((row) => (
                <tr key={row.scenario} className="border-b border-zinc-100 last:border-0 dark:border-zinc-800/60">
                  <td className={td}>{t(locale, row.scenario)}</td>
                  <td className={`${td} tabular-nums`}>{row.bonus}%</td>
                  <td className={`${td} tabular-nums`}>{pctFmt(locale, row.ret)}%</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="mt-2 text-xs text-zinc-500 dark:text-zinc-500">{t(locale, 'islandRefineNote')}</p>
      </section>

      <section className="rounded-lg border border-zinc-200 bg-white p-4 dark:border-zinc-800 dark:bg-zinc-900">
        <h3 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">{t(locale, 'islandArchetypesTitle')}</h3>
        <div className="mt-3 grid gap-3 md:grid-cols-2">
          {ARCHETYPES.map((arch) => (
            <article key={arch.title} className="rounded-lg border border-zinc-200 p-3 dark:border-zinc-800">
              <h4 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">{t(locale, arch.title)}</h4>
              <p className="mt-1 text-sm text-zinc-600 dark:text-zinc-400">{t(locale, arch.text)}</p>
              <div className="mt-2 grid grid-cols-2 gap-3">
                <div>
                  <p className="text-xs font-semibold uppercase tracking-wide text-emerald-700 dark:text-emerald-400">{t(locale, 'archPros')}</p>
                  <ul className="mt-1 list-disc space-y-1 pl-4 text-xs text-zinc-600 dark:text-zinc-400">
                    {arch.pros.map((key) => (
                      <li key={key}>{t(locale, key)}</li>
                    ))}
                  </ul>
                </div>
                <div>
                  <p className="text-xs font-semibold uppercase tracking-wide text-red-700 dark:text-red-400">{t(locale, 'archCons')}</p>
                  <ul className="mt-1 list-disc space-y-1 pl-4 text-xs text-zinc-600 dark:text-zinc-400">
                    {arch.cons.map((key) => (
                      <li key={key}>{t(locale, key)}</li>
                    ))}
                  </ul>
                </div>
              </div>
            </article>
          ))}
        </div>
      </section>

      <section className="rounded-lg border border-zinc-200 bg-white p-4 dark:border-zinc-800 dark:bg-zinc-900">
        <h3 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">{t(locale, 'islandProfitTitle')}</h3>
        <p className="mt-1 text-sm text-zinc-600 dark:text-zinc-400">{t(locale, 'islandProfitIntro')}</p>
        <ol className="mt-2 list-decimal space-y-2 pl-5 text-sm text-zinc-600 dark:text-zinc-400">
          {RANKING.map((key) => (
            <li key={key}>{t(locale, key)}</li>
          ))}
        </ol>
        <p className="mt-3 text-xs text-zinc-500 dark:text-zinc-500">{t(locale, 'profitNote')}</p>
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
