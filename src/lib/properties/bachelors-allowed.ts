const homes = new Set(["independent-house", "apartment-flat", "villa", "penthouse"]);
const nonHomes = new Set(["open-plot", "commercial-open-plot", "agricultural-land", "farm-land", "industrial-land", "warehouse", "factory", "shop", "office", "shopping-complex", "commercial-building"]);

export function supportsBachelorsAllowed(transaction: string, category: string, type: string) {
  return transaction === "rent" && Boolean(type) &&
    (homes.has(type) || (category === "residential" && !nonHomes.has(type)));
}

export function bachelorsAllowedLabel(value: unknown) {
  return value === "yes" ? "Yes" : value === "no" ? "No" : "";
}
