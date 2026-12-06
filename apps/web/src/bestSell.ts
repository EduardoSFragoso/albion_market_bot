// Sentinel value for the "sell at best city" option in sell-city selects.
// Panels resolve it over prices they already fetch (all MAIN_CITIES) with
// core's bestSellCity, then pass the resolved city to the calculators.
export const BEST_SELL_CITY = '__best__';
