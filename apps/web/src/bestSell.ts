// Sentinel value for the "sell at best city" option in sell-city selects.
// Panels resolve it over prices they already fetch (all MAIN_CITIES) with
// core's bestSellCity — which skips Caerleon and Black Market (PvP risk)
// unless the "sell.riskyCities" checkbox is on — then pass the resolved
// city to the calculators.
export const BEST_SELL_CITY = '__best__';

// Best city to BUY materials: unlike the sell side, the election happens
// server-side (same resolveBuyCity + risky check the API uses when the buy
// city is omitted) — the panel just sends buyCity=best and shows the city
// the API resolved in the response.
export const BEST_BUY_CITY = 'best';
