import { useState, useEffect } from 'react';

export interface TVLDataPoint {
  date: number;
  defiTvl: number;
  rwaTvl: number;
  stablecoinTvl: number;
  ratio: number;
}

export interface FeeDataPoint {
  date: number;
  defiFees: number;
  rwaFees: number;
  stablecoinFees: number;
}

export interface EthDominanceDataPoint {
  date: number;
  defiEthPercent: number;
  rwaEthPercent: number;
  stablecoinEthPercent: number;
}

export interface ProtocolInfo {
  slug: string;
  name: string;
  currentTvl: number;
}

interface ProtocolTVLHistory {
  date: number;
  totalLiquidityUSD: number;
}


// All RWA protocols from DeFiLlama RWA category (plus Maple Finance)
const TOP_RWA_PROTOCOLS = [
  'maple', 'tether-gold', 'paxos-gold', 'ondo-yield-assets', 'blackrock-buidl', 'circle-usyc',
  'centrifuge-protocol', 'spiko', 'ethena-usdtb', 'wisdomtree', 'superstate-ustb',
  'ondo-global-markets', 'anemoy-capital', 'midas-rwa', 'hastra', 'blockchain-capital',
  'gaib', 'xstocks', 'realt-tokens', 'theo-network-thbill', 'raac', 'usual', 're',
  'securitize-tokenized-aaa-clo-fund', 'liqi', 'digift', 'anzen-v2',
  'apollo-diversified-credit-securitize-fund', 'lofty', 'openeden-tbill', 'pleasing-gold',
  'kaio', 'sky-rwa', 'onre', 'openeden-usdo', 'vaneck-treasury-fund', 'matrixdock-xaum',
  'frax-usd', 'stusdt', 'origyn', 'sygnum-fiusd-liquidity-fund', 'dinari', 'clearpool-tpool',
  'tangible-rwa', 'brickken', 'nest-credit', 't-rize', 'goldfinger', 'vesta-equity',
  'asseto-aoabt', 'opentrade', 'etherfuse', 'comtech-gold', 'mu-digital', 'estate-protocol',
  'republic-note', 'meld-gold', 'backedfi', 'mansory', 'vnx', 'matrixdock-stbt',
  'uranium.io', 'digital-gold', 'binaryx-platform', 'asseto-cash+',
  'hamilton-lane-senior-credit-opportunities-securitize-fund', 'boson-protocol',
  'remora-markets', 'hiyield', 'kuma-protocol', 'gemswap-by-golden-swan-solutions',
  'denario', 'international-stable-currency', 'aria-protocol', 'ztln-p', 'landx-finance',
  'mineral-vault', 'mountain-protocol', 'gold-dao', 'klimadao', 'chateau', 'propbase',
  'realtyx', 'lista-rwa', 'solv-rwa', 'goldstation-rwa', 'cana-holdings-california-carbon-credits',
  'cache.gold', 'landshare', 'toucan-protocol', 'arca-labs-arcoin', 'aktionariat', 'zivoe',
  'fortunafi', 'frigg.eco', 'bondlink-finance', 'solv-vesting', 'verified-network', 'liveart',
  'tprotocol-v1', 'spice-protocol', 'newrlrwa', 'tprotocol-v2', 'asa.gold', 'naos-finance',
  'xassets', 'sweep', 'tokeniza', 'anzen-v1', 'altai-exchange', 'tangible-ustb', 'subunit',
  'solayer-usd', 'worldes', 'invar-finance', 'elyfi', 'untangled-rwa', 'fractit-fleet',
  'citadao', 'solid-world', 'bloom', 'sailing-protocol', 'aurus', 're.al-protocol',
  'zoth-ztln', 'xend-finance', 'pv01', 'maple-rwa', 'prosper', 'chips', 'kea-credit',
  'oro-finance', 'yieldbricks', 'grayscale',
];

export function useTVLData() {
  const [data, setData] = useState<TVLDataPoint[]>([]);
  const [feeData, setFeeData] = useState<FeeDataPoint[]>([]);
  const [ethDominanceData, setEthDominanceData] = useState<EthDominanceDataPoint[]>([]);
  const [protocols, setProtocols] = useState<ProtocolInfo[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [progress, setProgress] = useState({ current: 0, total: 5, message: '' });

  useEffect(() => {
    async function fetchData() {
      try {
        console.log('Starting data fetch...');

        // Fetch total DeFi TVL history
        setProgress({ current: 1, total: 3, message: 'Fetching DeFi TVL history...' });
        const defiResponse = await fetch('https://api.llama.fi/v2/historicalChainTvl');
        const defiData: { date: number; tvl: number }[] = await defiResponse.json();
        console.log('DeFi TVL fetched, entries:', defiData.length);

        // Fetch stablecoin market cap history (all stablecoins across all chains)
        setProgress({ current: 2, total: 5, message: 'Fetching Stablecoin data...' });
        const stablecoinResponse = await fetch('https://stablecoins.llama.fi/stablecoincharts/all');
        const stablecoinData: { date: number; totalCirculating: { peggedUSD: number } }[] = await stablecoinResponse.json();
        console.log('Stablecoin data fetched, entries:', stablecoinData.length);

        // Fetch Ethereum-specific DeFi TVL
        setProgress({ current: 3, total: 5, message: 'Fetching Ethereum DeFi TVL...' });
        const ethDefiResponse = await fetch('https://api.llama.fi/v2/historicalChainTvl/Ethereum');
        const ethDefiData: { date: number; tvl: number }[] = await ethDefiResponse.json();
        console.log('Ethereum DeFi TVL fetched, entries:', ethDefiData.length);

        // Fetch Ethereum-specific stablecoin data
        const ethStablecoinResponse = await fetch('https://stablecoins.llama.fi/stablecoincharts/Ethereum');
        const ethStablecoinData: { date: string; totalCirculating: { peggedUSD: number } }[] = await ethStablecoinResponse.json();
        console.log('Ethereum Stablecoin data fetched, entries:', ethStablecoinData.length);

        // Create maps of date -> TVL
        const defiTvlByDate = new Map<number, number>();
        defiData.forEach(item => {
          const normalizedDate = Math.floor(item.date / 86400) * 86400;
          defiTvlByDate.set(normalizedDate, item.tvl);
        });

        const stablecoinByDate = new Map<number, number>();
        stablecoinData.forEach(item => {
          const normalizedDate = Math.floor(item.date / 86400) * 86400;
          stablecoinByDate.set(normalizedDate, item.totalCirculating?.peggedUSD || 0);
        });

        // Ethereum-specific maps
        const ethDefiTvlByDate = new Map<number, number>();
        ethDefiData.forEach(item => {
          const normalizedDate = Math.floor(item.date / 86400) * 86400;
          ethDefiTvlByDate.set(normalizedDate, item.tvl);
        });

        const ethStablecoinByDate = new Map<number, number>();
        ethStablecoinData.forEach(item => {
          const normalizedDate = Math.floor(Number(item.date) / 86400) * 86400;
          ethStablecoinByDate.set(normalizedDate, item.totalCirculating?.peggedUSD || 0);
        });

        // Ethereum-specific RWA TVL map (and total from chainTvls for accurate percentage)
        const ethRwaTvlByDate = new Map<number, number>();
        const totalRwaFromChainsByDate = new Map<number, number>();

        // Track Maple Finance TVL separately to subtract from DeFi totals
        const mapleTvlByDate = new Map<number, number>();
        const mapleEthTvlByDate = new Map<number, number>();

        // Fetch RWA protocol TVL histories in parallel
        setProgress({ current: 4, total: 5, message: `Fetching ${TOP_RWA_PROTOCOLS.length} RWA protocols...` });
        console.log('Fetching RWA protocols...');

        const rwaTvlByDate = new Map<number, number>();
        const fetchedProtocols: ProtocolInfo[] = [];

        const protocolResults = await Promise.allSettled(
          TOP_RWA_PROTOCOLS.map(async (slug) => {
            const response = await fetch(`https://api.llama.fi/protocol/${slug}`);
            if (!response.ok) return null;
            const data = await response.json();
            return { slug, data };
          })
        );
        console.log('Protocol results:', protocolResults.filter(r => r.status === 'fulfilled').length, 'succeeded');

        for (const result of protocolResults) {
          if (result.status !== 'fulfilled' || !result.value) continue;

          const { slug, data: protocolData } = result.value;

          // Calculate current TVL from currentChainTvls
          let currentTvl = 0;
          if (protocolData.currentChainTvls) {
            currentTvl = Object.values(protocolData.currentChainTvls as Record<string, number>).reduce((sum: number, val: number) => sum + val, 0);
          }

          fetchedProtocols.push({
            slug,
            name: protocolData.name || slug,
            currentTvl,
          });

          // Aggregate TVL - use only tvl array (already aggregated across chains)
          // Don't use chainTvls as it would double-count
          const protocolTvlByDate = new Map<number, number>();

          if (protocolData.tvl && Array.isArray(protocolData.tvl)) {
            protocolData.tvl.forEach((item: ProtocolTVLHistory) => {
              const normalizedDate = Math.floor(item.date / 86400) * 86400;
              protocolTvlByDate.set(normalizedDate, item.totalLiquidityUSD);
            });
          }

          protocolTvlByDate.forEach((tvl, date) => {
            rwaTvlByDate.set(date, (rwaTvlByDate.get(date) || 0) + tvl);
          });

          // Track Maple Finance TVL separately to subtract from DeFi totals
          if (slug === 'maple') {
            protocolTvlByDate.forEach((tvl, date) => {
              mapleTvlByDate.set(date, tvl);
            });
          }

          // Track RWA TVL by chain for accurate Ethereum percentage calculation
          if (protocolData.chainTvls) {
            // Sum all chains for total (used for percentage calculation)
            for (const [chain, chainData] of Object.entries(protocolData.chainTvls)) {
              // Skip non-chain entries like "staking", "pool2", "borrowed", etc.
              if (!chainData || typeof chainData !== 'object') continue;
              const tvlArray = (chainData as { tvl?: ProtocolTVLHistory[] }).tvl;
              if (!tvlArray || !Array.isArray(tvlArray)) continue;

              // Skip derivative categories (they contain hyphens like "Ethereum-staking")
              if (chain.includes('-')) continue;

              tvlArray.forEach((item: ProtocolTVLHistory) => {
                const normalizedDate = Math.floor(item.date / 86400) * 86400;
                totalRwaFromChainsByDate.set(normalizedDate, (totalRwaFromChainsByDate.get(normalizedDate) || 0) + item.totalLiquidityUSD);

                if (chain === 'Ethereum') {
                  ethRwaTvlByDate.set(normalizedDate, (ethRwaTvlByDate.get(normalizedDate) || 0) + item.totalLiquidityUSD);

                  // Track Maple Ethereum TVL separately
                  if (slug === 'maple') {
                    mapleEthTvlByDate.set(normalizedDate, (mapleEthTvlByDate.get(normalizedDate) || 0) + item.totalLiquidityUSD);
                  }
                }
              });
            }
          }
        }

        fetchedProtocols.sort((a, b) => b.currentTvl - a.currentTvl);
        setProtocols(fetchedProtocols);

        // Fetch fees data
        setProgress({ current: 4, total: 4, message: 'Fetching fees data...' });
        console.log('Fetching fees data...');

        const feesResponse = await fetch('https://api.llama.fi/overview/fees');
        const feesData = await feesResponse.json();

        // Get total DeFi fees history
        const defiFeesByDate = new Map<number, number>();
        if (feesData.totalDataChart) {
          feesData.totalDataChart.forEach((item: [number, number]) => {
            const normalizedDate = Math.floor(item[0] / 86400) * 86400;
            defiFeesByDate.set(normalizedDate, item[1]);
          });
        }

        // Get RWA and Stablecoin protocol slugs from fees data
        const rwaFeeProtocols = feesData.protocols
          ?.filter((p: { category: string }) => p.category === 'RWA' || p.category === 'RWA Lending')
          .map((p: { slug: string }) => p.slug) || [];
        const stablecoinFeeProtocols = feesData.protocols
          ?.filter((p: { category: string }) => p.category === 'Stablecoin Issuer')
          .map((p: { slug: string }) => p.slug) || [];

        console.log('RWA fee protocols:', rwaFeeProtocols.length);
        console.log('Stablecoin fee protocols:', stablecoinFeeProtocols.length);

        // Fetch historical fees for RWA and Stablecoin protocols
        const rwaFeesByDate = new Map<number, number>();
        const stablecoinFeesByDate = new Map<number, number>();

        const feeProtocolResults = await Promise.allSettled([
          ...rwaFeeProtocols.map(async (slug: string) => {
            const response = await fetch(`https://api.llama.fi/summary/fees/${slug}`);
            if (!response.ok) return null;
            const data = await response.json();
            return { slug, data, type: 'rwa' };
          }),
          ...stablecoinFeeProtocols.map(async (slug: string) => {
            const response = await fetch(`https://api.llama.fi/summary/fees/${slug}`);
            if (!response.ok) return null;
            const data = await response.json();
            return { slug, data, type: 'stablecoin' };
          }),
        ]);

        for (const result of feeProtocolResults) {
          if (result.status !== 'fulfilled' || !result.value) continue;
          const { data: protocolFeeData, type } = result.value;

          if (protocolFeeData.totalDataChart) {
            protocolFeeData.totalDataChart.forEach((item: [number, number]) => {
              const normalizedDate = Math.floor(item[0] / 86400) * 86400;
              if (type === 'rwa') {
                rwaFeesByDate.set(normalizedDate, (rwaFeesByDate.get(normalizedDate) || 0) + item[1]);
              } else {
                stablecoinFeesByDate.set(normalizedDate, (stablecoinFeesByDate.get(normalizedDate) || 0) + item[1]);
              }
            });
          }
        }

        // Combine fee data
        const combinedFeeData: FeeDataPoint[] = [];
        const feeDates = Array.from(defiFeesByDate.keys()).sort((a, b) => a - b);

        feeDates.forEach(date => {
          const defiFees = defiFeesByDate.get(date) || 0;
          const rwaFees = rwaFeesByDate.get(date) || 0;
          const stablecoinFees = stablecoinFeesByDate.get(date) || 0;

          if (defiFees > 0) {
            combinedFeeData.push({
              date,
              defiFees,
              rwaFees,
              stablecoinFees,
            });
          }
        });

        console.log('Fee data points:', combinedFeeData.length);
        setFeeData(combinedFeeData);

        // Combine data
        const combinedData: TVLDataPoint[] = [];
        const sortedDates = Array.from(defiTvlByDate.keys()).sort((a, b) => a - b);
        const startDate = new Date('2019-01-01').getTime() / 1000;

        sortedDates.forEach(date => {
          if (date < startDate) return;

          const rawDefiTvl = defiTvlByDate.get(date) || 0;
          const mapleTvl = mapleTvlByDate.get(date) || 0;
          // Subtract Maple from DeFi since it's now counted in RWA
          const defiTvl = rawDefiTvl - mapleTvl;
          const rwaTvl = rwaTvlByDate.get(date) || 0;
          const stablecoinTvl = stablecoinByDate.get(date) || 0;

          if (defiTvl > 0) {
            combinedData.push({
              date,
              defiTvl,
              rwaTvl,
              stablecoinTvl,
              ratio: rwaTvl > 0 ? (rwaTvl / defiTvl) * 100 : 0,
            });
          }
        });

        console.log('Combined data points:', combinedData.length);
        console.log('Protocols loaded:', fetchedProtocols.length);
        setData(combinedData);

        // Calculate Ethereum dominance percentages
        const ethDominance: EthDominanceDataPoint[] = [];
        sortedDates.forEach(date => {
          if (date < startDate) return;

          const rawTotalDefiTvl = defiTvlByDate.get(date) || 0;
          const rawEthDefiTvl = ethDefiTvlByDate.get(date) || 0;
          const mapleTvl = mapleTvlByDate.get(date) || 0;
          const mapleEthTvl = mapleEthTvlByDate.get(date) || 0;
          // Subtract Maple from DeFi since it's now counted in RWA
          const totalDefiTvl = rawTotalDefiTvl - mapleTvl;
          const ethDefiTvl = rawEthDefiTvl - mapleEthTvl;
          // Use chainTvls-based totals for accurate RWA percentage
          const totalRwaTvl = totalRwaFromChainsByDate.get(date) || 0;
          const ethRwaTvl = ethRwaTvlByDate.get(date) || 0;
          const totalStablecoin = stablecoinByDate.get(date) || 0;
          const ethStablecoin = ethStablecoinByDate.get(date) || 0;

          if (totalDefiTvl > 0) {
            ethDominance.push({
              date,
              defiEthPercent: (ethDefiTvl / totalDefiTvl) * 100,
              rwaEthPercent: totalRwaTvl > 0 ? (ethRwaTvl / totalRwaTvl) * 100 : 0,
              stablecoinEthPercent: totalStablecoin > 0 ? (ethStablecoin / totalStablecoin) * 100 : 0,
            });
          }
        });

        console.log('Ethereum dominance data points:', ethDominance.length);
        setEthDominanceData(ethDominance);
        setLoading(false);
      } catch (e) {
        console.error('Fetch error:', e);
        setError(e instanceof Error ? e.message : 'Failed to fetch data');
        setLoading(false);
      }
    }

    fetchData();
  }, []);

  return { data, feeData, ethDominanceData, protocols, loading, error, progress };
}
