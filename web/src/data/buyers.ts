import { useQuery } from "@tanstack/react-query";
import { getBuyerProfile, getBuyerRecord, type BuyerProfile, type BuyerRecord } from "../contract/kola";
import { useEvents, useInvoices } from "./queries";
import { useSession } from "../wallet/session";

const KNOWN = ["GAF3BINMNKTFZFXFQLPPN2XL7WCKXIMIPYA5OQOGMCZG7FREIQOVUR4Y"];

export interface BuyerEntry {
  address: string;
  profile: BuyerProfile;
  record: BuyerRecord;
}

/**
 * Every buyer the contract has a profile for. The contract has no list
 * function, so candidates come from registry events, past invoices, the
 * sandbox buyer and the demo buyer; each is then read from the contract.
 */
export function useBuyerRegistry() {
  const { data: events } = useEvents();
  const { data: invoices } = useInvoices();
  const { session } = useSession();
  const candidates = [
    ...KNOWN,
    ...(session.kind === "sandbox" ? [session.accounts.buyer.address] : []),
    ...(events ?? []).filter((e) => e.kind.startsWith("buyer_") && e.party).map((e) => e.party!),
    ...(invoices ?? []).map((i) => i.buyer),
  ];
  const unique = [...new Set(candidates)].sort();
  return useQuery({
    queryKey: ["buyer-registry", unique.join(",")],
    queryFn: async (): Promise<BuyerEntry[]> => {
      const rows = await Promise.all(
        unique.map(async (address) => {
          const profile = await getBuyerProfile(address);
          return profile ? { address, profile, record: await getBuyerRecord(address) } : null;
        }),
      );
      return rows.filter((r): r is BuyerEntry => r !== null).sort((a, b) => a.profile.name.localeCompare(b.profile.name));
    },
    staleTime: 20_000,
  });
}

/** Verified buyers a supplier can invoice. */
export function useVerifiedBuyers() {
  const q = useBuyerRegistry();
  return { ...q, data: q.data?.filter((b) => b.profile.status === "Verified") };
}
