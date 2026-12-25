import { useQuery, useQueryClient } from "@tanstack/react-query";
import { getAllInvoices, getBuyerProfile, getBuyerRecord, getConfig, server, type Invoice } from "../contract/kola";
import { getArchivedEvents, getEvents, type KolaEvent } from "../contract/events";
import { getAccountState } from "../contract/account";

/** Testnet closes a ledger about every 5 seconds; polling faster gains nothing. */
const LIVE = 6_000;

/** Poll at `ms`, backing off to 30 s while the RPC is failing. */
const poll = (ms: number) => (query: { state: { status: string } }) => (query.state.status === "error" ? 30_000 : ms);

export const keys = {
  config: ["config"] as const,
  invoices: ["invoices"] as const,
  events: ["events"] as const,
  archive: ["event-archive"] as const,
  ledger: ["ledger"] as const,
  profile: (a: string) => ["profile", a] as const,
  record: (a: string) => ["record", a] as const,
  account: (a: string) => ["account", a] as const,
};

export const useConfig = () => useQuery({ queryKey: keys.config, queryFn: getConfig, staleTime: 5 * 60_000 });

export const useInvoices = () => useQuery({ queryKey: keys.invoices, queryFn: getAllInvoices, refetchInterval: poll(LIVE) });

export function useInvoice(id: number) {
  const q = useInvoices();
  return { ...q, data: q.data?.find((i) => i.id === id) };
}

/** Contract events. Archived history shows at once, and stays if the RPC can't be reached. */
export function useEvents() {
  const archive = useQuery({ queryKey: keys.archive, queryFn: getArchivedEvents, staleTime: Infinity });
  const live = useQuery({ queryKey: keys.events, queryFn: () => getEvents(), refetchInterval: poll(LIVE * 2) });
  const data = live.data ?? archive.data;
  return { ...live, data, isLoading: live.isLoading && !data };
}

export const useLedger = () =>
  useQuery({ queryKey: keys.ledger, queryFn: () => server.getLatestLedger(), refetchInterval: poll(LIVE) });

export const useBuyerProfile = (address: string | null | undefined) =>
  useQuery({
    queryKey: keys.profile(address ?? ""),
    queryFn: () => getBuyerProfile(address!),
    enabled: !!address,
    staleTime: 30_000,
  });

export const useBuyerRecord = (address: string | null | undefined) =>
  useQuery({
    queryKey: keys.record(address ?? ""),
    queryFn: () => getBuyerRecord(address!),
    enabled: !!address,
    staleTime: 15_000,
  });

export const useAccount = (address: string | null | undefined) =>
  useQuery({
    queryKey: keys.account(address ?? ""),
    queryFn: () => getAccountState(address!),
    enabled: !!address,
    refetchInterval: LIVE * 2,
  });

/** Every distinct buyer that appears on an invoice, plus their profiles. */
export function useBuyers(invoices: Invoice[] | undefined) {
  const addresses = [...new Set((invoices ?? []).map((i) => i.buyer))];
  return useQuery({
    queryKey: ["buyers", addresses.join(",")],
    queryFn: async () => {
      const entries = await Promise.all(
        addresses.map(async (a) => [a, await getBuyerProfile(a), await getBuyerRecord(a)] as const),
      );
      return new Map(entries.map(([a, profile, record]) => [a, { profile, record }]));
    },
    enabled: addresses.length > 0,
    staleTime: 15_000,
  });
}

/** Events grouped by invoice id, for timelines. */
export function eventsFor(events: KolaEvent[] | undefined, invoiceId: number) {
  return (events ?? []).filter((e) => e.invoiceId === invoiceId);
}

export function useRefreshAll() {
  const qc = useQueryClient();
  return () => qc.invalidateQueries();
}
