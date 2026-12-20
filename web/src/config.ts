/**
 * Network and contract settings. Defaults point at the public testnet
 * deployment recorded in deployments/testnet.json; override with VITE_* vars.
 */
const env = import.meta.env;

export const config = {
  rpcUrl: env.VITE_RPC_URL ?? "https://soroban-testnet.stellar.org",
  horizonUrl: env.VITE_HORIZON_URL ?? "https://horizon-testnet.stellar.org",
  friendbotUrl: "https://friendbot.stellar.org",
  networkPassphrase: "Test SDF Network ; September 2015",
  explorer: "https://stellar.expert/explorer/testnet",
  kolaId: env.VITE_KOLA_CONTRACT_ID ?? "CDC3372SOEBIGCDTQVZIW3LYAA4UV4GZVH3UWOZGWV5P4TW5LWP7XYS7",
  token: {
    code: "KUSD",
    issuer: "GAHMOCWQZNZA2JRHDNVFWGM2GQRLHW747MZBMV6XQ4AF3BOJJ3FNQLTX",
    contractId: "CAJADFWDUHVUVMSE4MJHSRNTTBXCRAHXYSECN5GLCAWLREFPJFBWFYGM",
    decimals: 7,
  },
  wasmSha256: "113b3492e49ba0e38ee4faafa3dedae4b385a865857d5b4d7579029e4b4d3b13",
  /**
   * Pays fees for passkey accounts and deploys them; the account address
   * follows from this address and the passkey (see web/server/relay.ts).
   */
  relayer: env.VITE_RELAYER ?? "GDIUTGECIL7DZJW6VUBNYEJTTIHTKWMBR7FPBJG2ZWQSVAKZFUVIPQJT",
  relayUrl: env.VITE_RELAY_URL ?? "/api/relay",
  /** Sandbox onboarding endpoint (registers test buyers, sends test KUSD). */
  opsUrl: env.VITE_OPS_URL ?? "/api/sandbox",
} as const;

/** The public source: the contract, the app, the tests and how to check every claim. */
export const repoUrl = "https://github.com/Excellency001-boop/kola";

export const links = {
  tx: (hash: string) => `${config.explorer}/tx/${hash}`,
  account: (address: string) => `${config.explorer}/${address.startsWith("C") ? "contract" : "account"}/${address}`,
};
