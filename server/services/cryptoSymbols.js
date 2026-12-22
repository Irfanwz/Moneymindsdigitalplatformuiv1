// Coins the prediction checker prices on CoinGecko: symbol or name -> CoinGecko id.
// Anything else is treated as a stock (LIVE-09).
export const CRYPTO_IDS = {
  BTC: "bitcoin", BITCOIN: "bitcoin",
  ETH: "ethereum", ETHEREUM: "ethereum",
  SOL: "solana", SOLANA: "solana",
  BNB: "binancecoin",
  XRP: "ripple",
  ADA: "cardano",
  DOGE: "dogecoin",
  DOT: "polkadot",
  AVAX: "avalanche-2",
  MATIC: "matic-network",
  LINK: "chainlink",
  UNI: "uniswap",
  LTC: "litecoin", LITECOIN: "litecoin",
  BCH: "bitcoin-cash",
  TRX: "tron", TRON: "tron",
  XLM: "stellar", STELLAR: "stellar",
  ATOM: "cosmos",
  NEAR: "near",
  SHIB: "shiba-inu",
  TON: "the-open-network",
  USDT: "tether", USDC: "usd-coin",
};

/** True for the coin symbols and names this checker prices on CoinGecko. */
export const isKnownCrypto = (symbol) => Boolean(symbol && CRYPTO_IDS[String(symbol).toUpperCase()]);
