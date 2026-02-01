import { useState, useMemo } from 'react';
import {
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  Area,
  ComposedChart,
  Legend,
  Line,
} from 'recharts';
import { format, subMonths, subYears } from 'date-fns';
import { useTVLData } from '../hooks/useTVLData';

type DateRange = '1M' | '3M' | '6M' | '1Y' | '2Y' | '3Y' | 'ALL';

function formatBillions(value: number): string {
  if (value >= 1e12) return `$${(value / 1e12).toFixed(1)}T`;
  if (value >= 1e9) return `$${(value / 1e9).toFixed(1)}B`;
  if (value >= 1e6) return `$${(value / 1e6).toFixed(1)}M`;
  return `$${value.toFixed(0)}`;
}

// Exponential regression: TVL(t) = a * e^(k*t)
// Fit by taking log: ln(TVL) = ln(a) + k*t, then use linear regression
function exponentialRegression(data: { x: number; y: number }[]): { a: number; k: number } {
  const n = data.length;
  if (n === 0) return { a: 1, k: 0 };

  // Filter out zero or negative values (can't take log)
  const validData = data.filter(d => d.y > 0);
  if (validData.length < 2) return { a: 1, k: 0 };

  // Transform to log space
  const logData = validData.map(d => ({ x: d.x, y: Math.log(d.y) }));

  // Linear regression on log-transformed data
  let sumX = 0, sumY = 0, sumXY = 0, sumX2 = 0;
  for (const point of logData) {
    sumX += point.x;
    sumY += point.y;
    sumXY += point.x * point.y;
    sumX2 += point.x * point.x;
  }

  const nn = logData.length;
  const denominator = nn * sumX2 - sumX * sumX;
  if (denominator === 0) return { a: 1, k: 0 };

  const k = (nn * sumXY - sumX * sumY) / denominator;
  const lnA = (sumY - k * sumX) / nn;
  const a = Math.exp(lnA);

  // Safeguard against invalid values
  if (!isFinite(a) || !isFinite(k)) return { a: 1, k: 0 };

  return { a, k };
}

function getStartDate(range: DateRange): Date {
  const now = new Date();
  switch (range) {
    case '1M': return subMonths(now, 1);
    case '3M': return subMonths(now, 3);
    case '6M': return subMonths(now, 6);
    case '1Y': return subYears(now, 1);
    case '2Y': return subYears(now, 2);
    case '3Y': return subYears(now, 3);
    case 'ALL': return new Date('2019-01-01');
  }
}

export function TVLRatioChart() {
  const { data, ethDominanceData, loading, error, progress } = useTVLData();
  const [dateRange, setDateRange] = useState<DateRange>('ALL');

  const filteredData = useMemo(() => {
    const startDate = getStartDate(dateRange);
    const startTimestamp = startDate.getTime() / 1000;
    return data.filter(d => d.date >= startTimestamp);
  }, [data, dateRange]);

  const chartData = useMemo(() => {
    const mapped = filteredData.map(d => ({
      ...d,
      dateFormatted: format(new Date(d.date * 1000), 'MMM yyyy'),
    }));
    // Sample for performance - fewer points for larger datasets
    const sampleRate = mapped.length > 500 ? 7 : mapped.length > 200 ? 3 : 1;
    return mapped.filter((_, i) => i % sampleRate === 0);
  }, [filteredData]);

  // Relative growth comparison: use the same sampled data as the charts
  const relativeGrowthData = useMemo(() => {
    // Use ALL data from 2019 (same as when dateRange is 'ALL')
    const startDate = new Date('2019-01-01').getTime() / 1000;
    const endDate = new Date('2026-01-31').getTime() / 1000;
    const allData = data.filter(d => d.date >= startDate);

    // Sample it the same way chartData does
    const sampleRate = allData.length > 500 ? 7 : allData.length > 200 ? 3 : 1;
    const sampled = allData.filter((_, i) => i % sampleRate === 0);

    // Find the first index where RWA has meaningful data (matches what shows on RWA chart)
    const firstRwaIndex = sampled.findIndex(d => d.rwaTvl > 50_000_000);

    // Extract the RWA values starting from that point
    const rwaValues = sampled.slice(firstRwaIndex).map(d => d.rwaTvl);

    // Exponential regression: TVL(t) = a * e^(k*t) using recent data
    const recentStartIdx = Math.floor(rwaValues.length * 0.5);
    const recentRwaData = rwaValues.slice(recentStartIdx);
    const rwaDataPoints = recentRwaData.map((y, i) => ({ x: recentStartIdx + i, y }));
    const { k } = exponentialRegression(rwaDataPoints);

    // Dampen growth rate and calculate projection starting from last RWA value
    const dampenedK = k * 0.75; // Reduce growth rate
    const lastRwaValue = rwaValues[rwaValues.length - 1] || 0;
    const lastRwaIndex = rwaValues.length - 1;

    // Create combined data: stablecoin uses its own timeline, RWA is shifted to start at index 0
    const combined = sampled.map((d, index) => {
      const isLastRwaPoint = index === rwaValues.length - 1;
      const isAfterRwaData = index >= rwaValues.length;

      // Project from last RWA value: lastValue * e^(k * (t - lastIndex))
      const timeSinceLastRwa = index - lastRwaIndex;
      const projectedValue = isLastRwaPoint || isAfterRwaData
        ? lastRwaValue * Math.exp(dampenedK * timeSinceLastRwa)
        : null;

      return {
        date: d.date,
        dateFormatted: format(new Date(d.date * 1000), 'MMM yyyy'),
        stablecoinTvl: d.stablecoinTvl,
        rwaTvl: index < rwaValues.length ? rwaValues[index] : null,
        rwaTrendProjected: projectedValue && isFinite(projectedValue) && projectedValue < 1e15 ? projectedValue : null,
      };
    });

    // Extend data to January 2026 with extrapolated trend
    const lastDate = sampled[sampled.length - 1]?.date || 0;
    const weekInSeconds = 86400 * 7;
    let currentDate = lastDate + weekInSeconds;
    let trendIndex = sampled.length;

    while (currentDate <= endDate) {
      const timeSinceLastRwa = trendIndex - lastRwaIndex;
      const projectedValue = lastRwaValue * Math.exp(dampenedK * timeSinceLastRwa);

      combined.push({
        date: currentDate,
        dateFormatted: format(new Date(currentDate * 1000), 'MMM yyyy'),
        stablecoinTvl: null as unknown as number,
        rwaTvl: null,
        rwaTrendProjected: isFinite(projectedValue) && projectedValue < 1e15 ? projectedValue : null,
      });
      currentDate += weekInSeconds;
      trendIndex++;
    }

    return combined;
  }, [data]);

  // Relative growth comparison: DeFi from Dec 2018 vs RWA from Nov 2021
  const defiVsRwaGrowthData = useMemo(() => {
    const startDate = new Date('2019-01-01').getTime() / 1000;
    const endDate = new Date('2026-01-31').getTime() / 1000;
    const allData = data.filter(d => d.date >= startDate);

    const sampleRate = allData.length > 500 ? 7 : allData.length > 200 ? 3 : 1;
    const sampled = allData.filter((_, i) => i % sampleRate === 0);

    const firstRwaIndex = sampled.findIndex(d => d.rwaTvl > 50_000_000);
    const rwaValues = sampled.slice(firstRwaIndex).map(d => d.rwaTvl);

    // Exponential regression: TVL(t) = a * e^(k*t) using recent data
    const recentStartIdx = Math.floor(rwaValues.length * 0.5);
    const recentRwaData = rwaValues.slice(recentStartIdx);
    const rwaDataPoints = recentRwaData.map((y, i) => ({ x: recentStartIdx + i, y }));
    const { k } = exponentialRegression(rwaDataPoints);

    // Dampen growth rate and calculate projection starting from last RWA value
    const dampenedK = k * 0.75; // Reduce growth rate
    const lastRwaValue = rwaValues[rwaValues.length - 1] || 0;
    const lastRwaIndex = rwaValues.length - 1;

    const combined = sampled.map((d, index) => {
      const isLastRwaPoint = index === rwaValues.length - 1;
      const isAfterRwaData = index >= rwaValues.length;

      // Project from last RWA value: lastValue * e^(k * (t - lastIndex))
      const timeSinceLastRwa = index - lastRwaIndex;
      const projectedValue = isLastRwaPoint || isAfterRwaData
        ? lastRwaValue * Math.exp(dampenedK * timeSinceLastRwa)
        : null;

      return {
        date: d.date,
        dateFormatted: format(new Date(d.date * 1000), 'MMM yyyy'),
        defiTvl: d.defiTvl,
        rwaTvl: index < rwaValues.length ? rwaValues[index] : null,
        rwaTrendProjected: projectedValue && isFinite(projectedValue) && projectedValue < 1e15 ? projectedValue : null,
      };
    });

    // Extend data to January 2026 with extrapolated trend
    const lastDate = sampled[sampled.length - 1]?.date || 0;
    const weekInSeconds = 86400 * 7;
    let currentDate = lastDate + weekInSeconds;
    let trendIndex = sampled.length;

    while (currentDate <= endDate) {
      const timeSinceLastRwa = trendIndex - lastRwaIndex;
      const projectedValue = lastRwaValue * Math.exp(dampenedK * timeSinceLastRwa);

      combined.push({
        date: currentDate,
        dateFormatted: format(new Date(currentDate * 1000), 'MMM yyyy'),
        defiTvl: null as unknown as number,
        rwaTvl: null,
        rwaTrendProjected: isFinite(projectedValue) && projectedValue < 1e15 ? projectedValue : null,
      });
      currentDate += weekInSeconds;
      trendIndex++;
    }

    return combined;
  }, [data]);

  // Ethereum dominance chart data
  const ethDominanceChartData = useMemo(() => {
    const startDate = getStartDate(dateRange);
    const startTimestamp = startDate.getTime() / 1000;
    const filtered = ethDominanceData.filter(d => d.date >= startTimestamp);

    // Sample for performance
    const sampleRate = filtered.length > 500 ? 7 : filtered.length > 200 ? 3 : 1;
    return filtered
      .filter((_, i) => i % sampleRate === 0)
      .map(d => ({
        ...d,
        dateFormatted: format(new Date(d.date * 1000), 'MMM yyyy'),
      }));
  }, [ethDominanceData, dateRange]);

  if (error) {
    return (
      <div className="chart-container error">
        <p>Error loading data: {error}</p>
      </div>
    );
  }

  if (loading) {
    return (
      <div className="chart-container loading">
        <div className="loader"></div>
        <p>Loading TVL data...</p>
        <p className="progress">{progress.message || 'Initializing...'}</p>
      </div>
    );
  }

  const latestData = data[data.length - 1];
  const latestEthData = ethDominanceData[ethDominanceData.length - 1];
  const dateRanges: DateRange[] = ['1M', '3M', '6M', '1Y', '2Y', '3Y', 'ALL'];

  return (
    <div className="chart-wrapper">
      <div className="stats-row">
        <div className="stat-card">
          <span className="stat-label">DeFi TVL</span>
          <span className="stat-value">{formatBillions(latestData?.defiTvl || 0)}</span>
        </div>
        <div className="stat-card">
          <span className="stat-label">RWA TVL</span>
          <span className="stat-value">{formatBillions(latestData?.rwaTvl || 0)}</span>
        </div>
        <div className="stat-card">
          <span className="stat-label">Stablecoins</span>
          <span className="stat-value">{formatBillions(latestData?.stablecoinTvl || 0)}</span>
        </div>
        <div className="stat-card">
          <span className="stat-label">RWA / DeFi Ratio</span>
          <span className="stat-value">{latestData?.ratio.toFixed(2)}%</span>
        </div>
      </div>

      <div className="stats-row">
        <div className="stat-card">
          <span className="stat-label">DeFi on Ethereum</span>
          <span className="stat-value">{latestEthData?.defiEthPercent.toFixed(1)}%</span>
        </div>
        <div className="stat-card">
          <span className="stat-label">RWA on Ethereum</span>
          <span className="stat-value">{latestEthData?.rwaEthPercent.toFixed(1)}%</span>
        </div>
        <div className="stat-card">
          <span className="stat-label">Stablecoins on Ethereum</span>
          <span className="stat-value">{latestEthData?.stablecoinEthPercent.toFixed(1)}%</span>
        </div>
      </div>

      {/* Date Range Selector */}
      <div className="date-range-selector">
        {dateRanges.map(range => (
          <button
            key={range}
            className={`range-btn ${dateRange === range ? 'active' : ''}`}
            onClick={() => setDateRange(range)}
          >
            {range}
          </button>
        ))}
      </div>

      {/* RWA/DeFi Ratio Chart */}
      <div className="chart-container">
        <h3>RWA TVL as % of Total DeFi TVL</h3>
        <ResponsiveContainer width="100%" height={350}>
          <ComposedChart data={chartData} margin={{ top: 20, right: 30, left: 20, bottom: 20 }}>
            <defs>
              <linearGradient id="ratioGradient" x1="0" y1="0" x2="0" y2="1">
                <stop offset="5%" stopColor="#8b5cf6" stopOpacity={0.3} />
                <stop offset="95%" stopColor="#8b5cf6" stopOpacity={0} />
              </linearGradient>
            </defs>
            <CartesianGrid strokeDasharray="3 3" stroke="#333" />
            <XAxis
              dataKey="dateFormatted"
              tick={{ fill: '#888', fontSize: 12 }}
              tickLine={{ stroke: '#444' }}
              interval="preserveStartEnd"
            />
            <YAxis
              tick={{ fill: '#888', fontSize: 12 }}
              tickLine={{ stroke: '#444' }}
              tickFormatter={(value) => `${value.toFixed(1)}%`}
              domain={['auto', 'auto']}
            />
            <Tooltip
              contentStyle={{
                backgroundColor: '#1a1a2e',
                border: '1px solid #333',
                borderRadius: '8px',
              }}
              formatter={(value) => value != null ? [`${Number(value).toFixed(3)}%`, 'RWA/DeFi Ratio'] : ['-', 'RWA/DeFi Ratio']}
              labelStyle={{ color: '#fff' }}
            />
            <Area
              type="monotone"
              dataKey="ratio"
              stroke="#8b5cf6"
              fill="url(#ratioGradient)"
              strokeWidth={2}
            />
          </ComposedChart>
        </ResponsiveContainer>
      </div>

      {/* Relative Growth Comparison: Stablecoins vs RWA */}
      <div className="chart-container">
        <h3>Relative Growth: Stablecoins (from Dec 2018) vs RWA (from Nov 2021)</h3>
        <ResponsiveContainer width="100%" height={350}>
          <ComposedChart data={relativeGrowthData} margin={{ top: 20, right: 30, left: 20, bottom: 20 }}>
            <defs>
              <linearGradient id="stableCompareGradient" x1="0" y1="0" x2="0" y2="1">
                <stop offset="5%" stopColor="#f59e0b" stopOpacity={0.3} />
                <stop offset="95%" stopColor="#f59e0b" stopOpacity={0} />
              </linearGradient>
              <linearGradient id="rwaCompareGradient" x1="0" y1="0" x2="0" y2="1">
                <stop offset="5%" stopColor="#10b981" stopOpacity={0.3} />
                <stop offset="95%" stopColor="#10b981" stopOpacity={0} />
              </linearGradient>
            </defs>
            <CartesianGrid strokeDasharray="3 3" stroke="#333" />
            <XAxis
              dataKey="dateFormatted"
              tick={{ fill: '#888', fontSize: 12 }}
              tickLine={{ stroke: '#444' }}
              interval="preserveStartEnd"
            />
            <YAxis
              tick={{ fill: '#888', fontSize: 12 }}
              tickLine={{ stroke: '#444' }}
              tickFormatter={formatBillions}
              domain={[0, 'auto']}
            />
            <Tooltip
              contentStyle={{
                backgroundColor: '#1a1a2e',
                border: '1px solid #333',
                borderRadius: '8px',
              }}
              formatter={(value, name) => {
                if (value == null) return ['-', String(name)];
                const labels: Record<string, string> = {
                  stablecoinTvl: 'Stablecoin Market Cap',
                  rwaTvl: 'RWA TVL',
                  rwaTrendProjected: 'RWA Trend (projected)',
                };
                return [formatBillions(Number(value)), labels[String(name)] || String(name)];
              }}
              labelStyle={{ color: '#fff' }}
            />
            <Legend
              wrapperStyle={{ paddingTop: '10px' }}
              formatter={(value) => {
                if (value === 'stablecoinTvl') return <span style={{ color: '#f59e0b' }}>Stablecoins (Dec 2018 start)</span>;
                if (value === 'rwaTvl') return <span style={{ color: '#10b981' }}>RWA TVL (Nov 2021 start, shifted)</span>;
                if (value === 'rwaTrendProjected') return <span style={{ color: '#10b981' }}>RWA Trend (projected)</span>;
                return value;
              }}
            />
            <Area
              type="monotone"
              dataKey="stablecoinTvl"
              stroke="#f59e0b"
              fill="url(#stableCompareGradient)"
              strokeWidth={2}
              name="stablecoinTvl"
            />
            <Area
              type="monotone"
              dataKey="rwaTvl"
              stroke="#10b981"
              fill="url(#rwaCompareGradient)"
              strokeWidth={2}
              name="rwaTvl"
              connectNulls={false}
            />
            <Line
              type="monotone"
              dataKey="rwaTrendProjected"
              stroke="#10b981"
              strokeWidth={2}
              strokeDasharray="5 5"
              dot={false}
              name="rwaTrendProjected"
            />
          </ComposedChart>
        </ResponsiveContainer>
      </div>

      {/* Relative Growth Comparison: DeFi vs RWA */}
      <div className="chart-container">
        <h3>Relative Growth: DeFi (from Dec 2018) vs RWA (from Nov 2021)</h3>
        <ResponsiveContainer width="100%" height={350}>
          <ComposedChart data={defiVsRwaGrowthData} margin={{ top: 20, right: 30, left: 20, bottom: 20 }}>
            <defs>
              <linearGradient id="defiCompareGradient" x1="0" y1="0" x2="0" y2="1">
                <stop offset="5%" stopColor="#3b82f6" stopOpacity={0.3} />
                <stop offset="95%" stopColor="#3b82f6" stopOpacity={0} />
              </linearGradient>
              <linearGradient id="rwaCompareGradient2" x1="0" y1="0" x2="0" y2="1">
                <stop offset="5%" stopColor="#10b981" stopOpacity={0.3} />
                <stop offset="95%" stopColor="#10b981" stopOpacity={0} />
              </linearGradient>
            </defs>
            <CartesianGrid strokeDasharray="3 3" stroke="#333" />
            <XAxis
              dataKey="dateFormatted"
              tick={{ fill: '#888', fontSize: 12 }}
              tickLine={{ stroke: '#444' }}
              interval="preserveStartEnd"
            />
            <YAxis
              tick={{ fill: '#888', fontSize: 12 }}
              tickLine={{ stroke: '#444' }}
              tickFormatter={formatBillions}
              domain={[0, 'auto']}
            />
            <Tooltip
              contentStyle={{
                backgroundColor: '#1a1a2e',
                border: '1px solid #333',
                borderRadius: '8px',
              }}
              formatter={(value, name) => {
                if (value == null) return ['-', String(name)];
                const labels: Record<string, string> = {
                  defiTvl: 'DeFi TVL',
                  rwaTvl: 'RWA TVL',
                  rwaTrendProjected: 'RWA Trend (projected)',
                };
                return [formatBillions(Number(value)), labels[String(name)] || String(name)];
              }}
              labelStyle={{ color: '#fff' }}
            />
            <Legend
              wrapperStyle={{ paddingTop: '10px' }}
              formatter={(value) => {
                if (value === 'defiTvl') return <span style={{ color: '#3b82f6' }}>DeFi TVL (Dec 2018 start)</span>;
                if (value === 'rwaTvl') return <span style={{ color: '#10b981' }}>RWA TVL (Nov 2021 start, shifted)</span>;
                if (value === 'rwaTrendProjected') return <span style={{ color: '#10b981' }}>RWA Trend (projected)</span>;
                return value;
              }}
            />
            <Area
              type="monotone"
              dataKey="defiTvl"
              stroke="#3b82f6"
              fill="url(#defiCompareGradient)"
              strokeWidth={2}
              name="defiTvl"
            />
            <Area
              type="monotone"
              dataKey="rwaTvl"
              stroke="#10b981"
              fill="url(#rwaCompareGradient2)"
              strokeWidth={2}
              name="rwaTvl"
              connectNulls={false}
            />
            <Line
              type="monotone"
              dataKey="rwaTrendProjected"
              stroke="#10b981"
              strokeWidth={2}
              strokeDasharray="5 5"
              dot={false}
              name="rwaTrendProjected"
            />
          </ComposedChart>
        </ResponsiveContainer>
      </div>

      {/* DeFi TVL Chart */}
      <div className="chart-container">
        <h3>Total DeFi TVL</h3>
        <ResponsiveContainer width="100%" height={300}>
          <ComposedChart data={chartData} margin={{ top: 20, right: 30, left: 20, bottom: 20 }}>
            <defs>
              <linearGradient id="defiGradient" x1="0" y1="0" x2="0" y2="1">
                <stop offset="5%" stopColor="#3b82f6" stopOpacity={0.3} />
                <stop offset="95%" stopColor="#3b82f6" stopOpacity={0} />
              </linearGradient>
            </defs>
            <CartesianGrid strokeDasharray="3 3" stroke="#333" />
            <XAxis
              dataKey="dateFormatted"
              tick={{ fill: '#888', fontSize: 12 }}
              tickLine={{ stroke: '#444' }}
              interval="preserveStartEnd"
            />
            <YAxis
              tick={{ fill: '#888', fontSize: 12 }}
              tickLine={{ stroke: '#444' }}
              tickFormatter={formatBillions}
              domain={['auto', 'auto']}
            />
            <Tooltip
              contentStyle={{
                backgroundColor: '#1a1a2e',
                border: '1px solid #333',
                borderRadius: '8px',
              }}
              formatter={(value) => value != null ? [formatBillions(Number(value)), 'DeFi TVL'] : ['-', 'DeFi TVL']}
              labelStyle={{ color: '#fff' }}
            />
            <Area
              type="monotone"
              dataKey="defiTvl"
              stroke="#3b82f6"
              fill="url(#defiGradient)"
              strokeWidth={2}
            />
          </ComposedChart>
        </ResponsiveContainer>
      </div>

      {/* RWA TVL Chart */}
      <div className="chart-container">
        <h3>RWA TVL</h3>
        <ResponsiveContainer width="100%" height={300}>
          <ComposedChart data={chartData} margin={{ top: 20, right: 30, left: 20, bottom: 20 }}>
            <defs>
              <linearGradient id="rwaGradient" x1="0" y1="0" x2="0" y2="1">
                <stop offset="5%" stopColor="#10b981" stopOpacity={0.3} />
                <stop offset="95%" stopColor="#10b981" stopOpacity={0} />
              </linearGradient>
            </defs>
            <CartesianGrid strokeDasharray="3 3" stroke="#333" />
            <XAxis
              dataKey="dateFormatted"
              tick={{ fill: '#888', fontSize: 12 }}
              tickLine={{ stroke: '#444' }}
              interval="preserveStartEnd"
            />
            <YAxis
              tick={{ fill: '#888', fontSize: 12 }}
              tickLine={{ stroke: '#444' }}
              tickFormatter={formatBillions}
              domain={['auto', 'auto']}
            />
            <Tooltip
              contentStyle={{
                backgroundColor: '#1a1a2e',
                border: '1px solid #333',
                borderRadius: '8px',
              }}
              formatter={(value) => value != null ? [formatBillions(Number(value)), 'RWA TVL'] : ['-', 'RWA TVL']}
              labelStyle={{ color: '#fff' }}
            />
            <Area
              type="monotone"
              dataKey="rwaTvl"
              stroke="#10b981"
              fill="url(#rwaGradient)"
              strokeWidth={2}
            />
          </ComposedChart>
        </ResponsiveContainer>
      </div>

      {/* Stablecoins Chart */}
      <div className="chart-container">
        <h3>Stablecoin Market Cap</h3>
        <ResponsiveContainer width="100%" height={300}>
          <ComposedChart data={chartData} margin={{ top: 20, right: 30, left: 20, bottom: 20 }}>
            <defs>
              <linearGradient id="stableGradient" x1="0" y1="0" x2="0" y2="1">
                <stop offset="5%" stopColor="#f59e0b" stopOpacity={0.3} />
                <stop offset="95%" stopColor="#f59e0b" stopOpacity={0} />
              </linearGradient>
            </defs>
            <CartesianGrid strokeDasharray="3 3" stroke="#333" />
            <XAxis
              dataKey="dateFormatted"
              tick={{ fill: '#888', fontSize: 12 }}
              tickLine={{ stroke: '#444' }}
              interval="preserveStartEnd"
            />
            <YAxis
              tick={{ fill: '#888', fontSize: 12 }}
              tickLine={{ stroke: '#444' }}
              tickFormatter={formatBillions}
              domain={['auto', 'auto']}
            />
            <Tooltip
              contentStyle={{
                backgroundColor: '#1a1a2e',
                border: '1px solid #333',
                borderRadius: '8px',
              }}
              formatter={(value) => value != null ? [formatBillions(Number(value)), 'Stablecoin Market Cap'] : ['-', 'Stablecoin Market Cap']}
              labelStyle={{ color: '#fff' }}
            />
            <Area
              type="monotone"
              dataKey="stablecoinTvl"
              stroke="#f59e0b"
              fill="url(#stableGradient)"
              strokeWidth={2}
            />
          </ComposedChart>
        </ResponsiveContainer>
      </div>

      {/* Ethereum Dominance: DeFi */}
      <div className="chart-container">
        <h3>Ethereum % of Total DeFi TVL</h3>
        <ResponsiveContainer width="100%" height={300}>
          <ComposedChart data={ethDominanceChartData} margin={{ top: 20, right: 30, left: 20, bottom: 20 }}>
            <defs>
              <linearGradient id="ethDefiGradient" x1="0" y1="0" x2="0" y2="1">
                <stop offset="5%" stopColor="#627eea" stopOpacity={0.3} />
                <stop offset="95%" stopColor="#627eea" stopOpacity={0} />
              </linearGradient>
            </defs>
            <CartesianGrid strokeDasharray="3 3" stroke="#333" />
            <XAxis
              dataKey="dateFormatted"
              tick={{ fill: '#888', fontSize: 12 }}
              tickLine={{ stroke: '#444' }}
              interval="preserveStartEnd"
            />
            <YAxis
              tick={{ fill: '#888', fontSize: 12 }}
              tickLine={{ stroke: '#444' }}
              tickFormatter={(value) => `${value.toFixed(0)}%`}
              domain={[0, 100]}
            />
            <Tooltip
              contentStyle={{
                backgroundColor: '#1a1a2e',
                border: '1px solid #333',
                borderRadius: '8px',
              }}
              formatter={(value) => value != null ? [`${Number(value).toFixed(1)}%`, 'Ethereum Share'] : ['-', 'Ethereum Share']}
              labelStyle={{ color: '#fff' }}
            />
            <Area
              type="monotone"
              dataKey="defiEthPercent"
              stroke="#627eea"
              fill="url(#ethDefiGradient)"
              strokeWidth={2}
            />
          </ComposedChart>
        </ResponsiveContainer>
      </div>

      {/* Ethereum Dominance: RWA */}
      <div className="chart-container">
        <h3>Ethereum % of Total RWA TVL</h3>
        <ResponsiveContainer width="100%" height={300}>
          <ComposedChart data={ethDominanceChartData} margin={{ top: 20, right: 30, left: 20, bottom: 20 }}>
            <defs>
              <linearGradient id="ethRwaGradient" x1="0" y1="0" x2="0" y2="1">
                <stop offset="5%" stopColor="#10b981" stopOpacity={0.3} />
                <stop offset="95%" stopColor="#10b981" stopOpacity={0} />
              </linearGradient>
            </defs>
            <CartesianGrid strokeDasharray="3 3" stroke="#333" />
            <XAxis
              dataKey="dateFormatted"
              tick={{ fill: '#888', fontSize: 12 }}
              tickLine={{ stroke: '#444' }}
              interval="preserveStartEnd"
            />
            <YAxis
              tick={{ fill: '#888', fontSize: 12 }}
              tickLine={{ stroke: '#444' }}
              tickFormatter={(value) => `${value.toFixed(0)}%`}
              domain={[0, 100]}
            />
            <Tooltip
              contentStyle={{
                backgroundColor: '#1a1a2e',
                border: '1px solid #333',
                borderRadius: '8px',
              }}
              formatter={(value) => value != null ? [`${Number(value).toFixed(1)}%`, 'Ethereum Share'] : ['-', 'Ethereum Share']}
              labelStyle={{ color: '#fff' }}
            />
            <Area
              type="monotone"
              dataKey="rwaEthPercent"
              stroke="#10b981"
              fill="url(#ethRwaGradient)"
              strokeWidth={2}
            />
          </ComposedChart>
        </ResponsiveContainer>
      </div>

      {/* Ethereum Dominance: Stablecoins */}
      <div className="chart-container">
        <h3>Ethereum % of Total Stablecoin Market Cap</h3>
        <ResponsiveContainer width="100%" height={300}>
          <ComposedChart data={ethDominanceChartData} margin={{ top: 20, right: 30, left: 20, bottom: 20 }}>
            <defs>
              <linearGradient id="ethStableGradient" x1="0" y1="0" x2="0" y2="1">
                <stop offset="5%" stopColor="#f59e0b" stopOpacity={0.3} />
                <stop offset="95%" stopColor="#f59e0b" stopOpacity={0} />
              </linearGradient>
            </defs>
            <CartesianGrid strokeDasharray="3 3" stroke="#333" />
            <XAxis
              dataKey="dateFormatted"
              tick={{ fill: '#888', fontSize: 12 }}
              tickLine={{ stroke: '#444' }}
              interval="preserveStartEnd"
            />
            <YAxis
              tick={{ fill: '#888', fontSize: 12 }}
              tickLine={{ stroke: '#444' }}
              tickFormatter={(value) => `${value.toFixed(0)}%`}
              domain={[0, 100]}
            />
            <Tooltip
              contentStyle={{
                backgroundColor: '#1a1a2e',
                border: '1px solid #333',
                borderRadius: '8px',
              }}
              formatter={(value) => value != null ? [`${Number(value).toFixed(1)}%`, 'Ethereum Share'] : ['-', 'Ethereum Share']}
              labelStyle={{ color: '#fff' }}
            />
            <Area
              type="monotone"
              dataKey="stablecoinEthPercent"
              stroke="#f59e0b"
              fill="url(#ethStableGradient)"
              strokeWidth={2}
            />
          </ComposedChart>
        </ResponsiveContainer>
      </div>

      <p className="data-source">
        Data sources: <a href="https://defillama.com" target="_blank" rel="noopener noreferrer">DeFiLlama</a>
      </p>
    </div>
  );
}
