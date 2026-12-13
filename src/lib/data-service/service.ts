import { getDisplayYearMonth } from '@/lib/data-formatters'
import { logger } from '@/lib/logger'
import { TRANSACTION_GROWTH_VALUE } from '@/lib/stats'
import type {
  ChurnAnalyticsData,
  LeadAttributionData,
  LeadTrendData,
  GrowthData,
  YearOverYearData,
  TopPartnerData,
  AllAnalyticsDataBundle,
} from '@/types/analytics'
import { BASE_METRICS } from './generators/base'
import { generateChurnData } from './generators/churn'
import { generateLeadAttributionData } from './generators/lead-attribution'
import { generateLeadTrendData } from './generators/lead-trends'
import { generateGrowthData, REVENUE_TREND_QUARTERS } from './generators/growth'
import { generateYearOverYearData } from './generators/year-over-year'
import { generateTopPartnersData } from './generators/top-partners'
import { DataCacheService, type CacheStats } from './cache'

// Main analytics data service
export class AnalyticsDataService {
  private cache: DataCacheService
  // In-flight de-duplication for getAllAnalyticsData: concurrent cache-miss
  // callers share one generation pass instead of each regenerating. The
  // `await Promise.all` in the generator yields the event loop between the
  // cache read and write, so without this two overlapping requests would
  // double-generate the bundle.
  private inFlightAll: { key: string; promise: Promise<AllAnalyticsDataBundle> } | null = null

  constructor() {
    this.cache = new DataCacheService()
  }

  async getChurnData(
    months: number = 12,
    useCache: boolean = true,
    now: Date = new Date()
  ): Promise<ChurnAnalyticsData[]> {
    const { year, month } = getDisplayYearMonth(now)
    const cacheKey = `churn-data-${months}-${year}-${month}`

    if (useCache) {
      const cached = this.cache.get<ChurnAnalyticsData[]>(cacheKey)
      if (cached) return cached
    }

    logger.info('Generating churn analytics data', { months })
    const data = generateChurnData(BASE_METRICS, months, undefined, now)

    if (useCache) {
      this.cache.set(cacheKey, data, 10 * 60 * 1000) // Cache for 10 minutes
    }

    return data
  }

  async getLeadAttributionData(useCache: boolean = true): Promise<LeadAttributionData[]> {
    const cacheKey = 'lead-attribution-data'

    if (useCache) {
      const cached = this.cache.get<LeadAttributionData[]>(cacheKey)
      if (cached) return cached
    }

    logger.info('Generating lead attribution data')
    const data = generateLeadAttributionData()

    if (useCache) {
      this.cache.set(cacheKey, data, 15 * 60 * 1000) // Cache for 15 minutes
    }

    return data
  }

  async getLeadTrendData(
    months: number = 12,
    useCache: boolean = true,
    now: Date = new Date()
  ): Promise<LeadTrendData[]> {
    const { year, month } = getDisplayYearMonth(now)
    const cacheKey = `lead-trend-data-${months}-${year}-${month}`

    if (useCache) {
      const cached = this.cache.get<LeadTrendData[]>(cacheKey)
      if (cached) return cached
    }

    logger.info('Generating lead trend data', { months })
    const data = generateLeadTrendData(months, undefined, now)

    if (useCache) {
      this.cache.set(cacheKey, data, 10 * 60 * 1000)
    }

    return data
  }

  async getGrowthData(
    quarters: number = REVENUE_TREND_QUARTERS,
    useCache: boolean = true,
    now: Date = new Date()
  ): Promise<GrowthData[]> {
    // The window ends at the last completed Chicago quarter, so the key carries it.
    const { year, month } = getDisplayYearMonth(now)
    const cacheKey = `growth-data-${quarters}-${year}-Q${Math.floor(month / 3) + 1}`

    if (useCache) {
      const cached = this.cache.get<GrowthData[]>(cacheKey)
      if (cached) return cached
    }

    logger.info('Generating growth data', { quarters })
    const data = generateGrowthData(BASE_METRICS, quarters, undefined, now)

    if (useCache) {
      this.cache.set(cacheKey, data, 10 * 60 * 1000) // Cache for 10 minutes
    }

    return data
  }

  async getYearOverYearData(
    years: number = 5,
    useCache: boolean = true
  ): Promise<YearOverYearData[]> {
    const cacheKey = `yoy-data-${years}`

    if (useCache) {
      const cached = this.cache.get<YearOverYearData[]>(cacheKey)
      if (cached) return cached
    }

    logger.info('Generating year-over-year data', { years })
    const data = generateYearOverYearData(BASE_METRICS, years, undefined, {
      latestTransactionGrowthPct: TRANSACTION_GROWTH_VALUE,
    })

    if (useCache) {
      this.cache.set(cacheKey, data, 20 * 60 * 1000) // Cache for 20 minutes
    }

    return data
  }

  async getTopPartnersData(
    count: number = 15,
    useCache: boolean = true
  ): Promise<TopPartnerData[]> {
    const cacheKey = `top-partners-${count}`

    if (useCache) {
      const cached = this.cache.get<TopPartnerData[]>(cacheKey)
      if (cached) return cached
    }

    logger.info('Generating top partners data', { count })
    const data = generateTopPartnersData(count)

    if (useCache) {
      this.cache.set(cacheKey, data, 15 * 60 * 1000) // Cache for 15 minutes
    }

    return data
  }

  // Get all analytics data in one call for dashboard
  async getAllAnalyticsData(now: Date = new Date()): Promise<AllAnalyticsDataBundle> {
    // Every child slice windows on the Chicago month, so the bundle is keyed by it.
    const { year, month } = getDisplayYearMonth(now)
    const cacheKey = `all-analytics-data-${year}-${month}`
    const cached = this.cache.get<AllAnalyticsDataBundle>(cacheKey)

    if (cached) {
      logger.debug('Returning cached analytics data')
      return cached
    }

    // Coalesce concurrent cache-miss callers (same month) onto a single generation pass.
    if (this.inFlightAll?.key === cacheKey) return this.inFlightAll.promise

    const promise = this.generateAllAnalyticsData(cacheKey, now).finally(() => {
      if (this.inFlightAll?.promise === promise) this.inFlightAll = null
    })
    this.inFlightAll = { key: cacheKey, promise }
    return promise
  }

  private async generateAllAnalyticsData(
    cacheKey: string,
    now: Date
  ): Promise<AllAnalyticsDataBundle> {
    logger.info('Generating complete analytics dataset')

    const [churn, leadAttribution, leadTrends, growth, yearOverYear, topPartners] =
      await Promise.all([
        this.getChurnData(12, false, now),
        this.getLeadAttributionData(false),
        this.getLeadTrendData(12, false, now),
        this.getGrowthData(REVENUE_TREND_QUARTERS, false, now),
        this.getYearOverYearData(5, false),
        this.getTopPartnersData(15, false),
      ])

    const allData = {
      churn,
      leadAttribution,
      leadTrends,
      growth,
      yearOverYear,
      topPartners,
    }

    this.cache.set(cacheKey, allData, 8 * 60 * 1000) // Cache for 8 minutes

    return allData
  }

  // Clear all cached data
  clearCache(): void {
    this.cache.clear()
    logger.info('Analytics data cache cleared')
  }

  // Get cache statistics
  getCacheStats(): CacheStats {
    return this.cache.getStats()
  }

  // Cleanup method for proper resource management
  destroy(): void {
    this.cache.destroy()
  }
}

// Export singleton instance
export const analyticsDataService = new AnalyticsDataService()
