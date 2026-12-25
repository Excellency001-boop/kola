/**
 * Names for addresses. Buyers have verified names on-chain; everyone else is
 * just an address, so names here are labels, never claims. Sources, in order:
 * names the user typed, the sandbox accounts they created, and the demo
 * identities listed in deployments/testnet.json.
 */
const KEY = "kola.labels.v1";

const demo: Record<string, string> = {
  GBC6EO3KLHXDHGAIVFROEPYE43OFID5AACZJRZCSMBAC6WU4ST3VJ4S3: "Adeyemi Packaging Ltd",
  GAF3BINMNKTFZFXFQLPPN2XL7WCKXIMIPYA5OQOGMCZG7FREIQOVUR4Y: "Mainland Foods Ltd",
  GCSJWXKVS5TAZ3RCD532P6ADCNQE7MM7MHAA7MC3DBE5GPTVELXMZI3F: "Harbour Cement Ltd",
  GCE7QJZYDEKWWKJA36Z7JXGMS7TP6PKCKBJFYJJZHN7QOIQI3QARR2OA: "Iroko Capital (demo funder)",
  GDVLE4WPYPCC444MPMXRVIEXRZZC7JWB5QDT7XA7G5IEEGHGKLH4OZ74: "Kola treasury",
};

type Listener = () => void;
const listeners = new Set<Listener>();
let labels: Record<string, string> = load();

function load(): Record<string, string> {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? "{}") as Record<string, string>;
  } catch {
    return {};
  }
}

export const directory = {
  name(address: string): string | null {
    return labels[address] ?? demo[address] ?? null;
  },
  isDemo(address: string) {
    return address in demo;
  },
  setLabel(address: string, name: string) {
    labels = { ...labels, [address]: name.trim() };
    if (!name.trim()) delete labels[address];
    localStorage.setItem(KEY, JSON.stringify(labels));
    listeners.forEach((l) => l());
  },
  subscribe(listener: Listener) {
    listeners.add(listener);
    return () => listeners.delete(listener);
  },
  snapshot: () => labels,
};
