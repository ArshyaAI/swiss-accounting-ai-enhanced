// =====================================================
// Historical Pattern Analyzer for Swiss Accounting Automation
// Implements Phase 2: Historical Pattern Analysis (+18% Accuracy)
// =====================================================

/// <reference types="https://esm.sh/@supabase/functions-js/src/edge-runtime.d.ts" />

import { serve } from "https://deno.land/std@0.168.0/http/server.ts"
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'

interface HistoricalPattern {
  counterparty: string
  suggestedDebitAccount: string
  suggestedCreditAccount: string
  frequency: number
  avgConfidence: number
  confidenceVariance: number
  firstSeen: string
  lastSeen: string
  avgAmount: number
  amountVariance: number
  vatRate: number
  accountName: string
}

interface StatisticalRule {
  counterparty: string
  account: string
  accountName: string
  confidence: number
  frequency: number
  reliability: number  // 0-100 based on consistency
  vatRate: number
  amountRange: {
    min: number
    max: number
    avg: number
  }
  lastUsed: string
  trendDirection: 'stable' | 'increasing' | 'decreasing'
}

interface PatternAnalysisResult {
  patterns: StatisticalRule[]
  statistics: {
    totalPatterns: number
    highReliability: number  // reliability >= 90
    mediumReliability: number  // reliability 70-89
    lowReliability: number  // reliability < 70
    avgFrequency: number
    coverageRate: number  // % of transactions covered by patterns
  }
  recommendations: string[]
}

serve(async (req) => {
  const corsHeaders = {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  }

  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders })
  }

  try {
    const supabaseClient = createClient(
      Deno.env.get('SUPABASE_URL') ?? '',
      Deno.env.get('SUPABASE_ANON_KEY') ?? '',
      {
        global: {
          headers: { Authorization: req.headers.get('Authorization')! },
        },
      }
    )

    const { data: { user } } = await supabaseClient.auth.getUser()
    if (!user) {
      return new Response(
        JSON.stringify({ error: 'Unauthorized' }),
        { status: 401, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      )
    }

    const url = new URL(req.url)
    const action = url.searchParams.get('action')

    switch (action) {
      case 'analyze':
        return await analyzeHistoricalPatterns(req, supabaseClient, corsHeaders)
      
      case 'get_pattern':
        return await getPatternForTransaction(req, supabaseClient, corsHeaders)
      
      case 'refresh_cache':
        return await refreshPatternCache(req, supabaseClient, corsHeaders)
      
      case 'trend_analysis':
        return await analyzeTrends(req, supabaseClient, corsHeaders)
      
      default:
        return new Response(
          JSON.stringify({ error: 'Invalid action' }),
          { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
        )
    }
  } catch (error) {
    console.error('Error in historical-pattern-analyzer function:', error)
    return new Response(
      JSON.stringify({ error: error.message }),
      { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    )
  }
})

/**
 * Analyze historical patterns for a project/mandate
 * Looks back 24 months and identifies repetitive transaction patterns
 */
async function analyzeHistoricalPatterns(req: Request, supabaseClient: any, corsHeaders: any) {
  const url = new URL(req.url)
  const projectId = url.searchParams.get('projectId')
  const mandateId = url.searchParams.get('mandateId')
  const lookbackMonths = parseInt(url.searchParams.get('lookbackMonths') || '24')
  const minFrequency = parseInt(url.searchParams.get('minFrequency') || '3')

  // Calculate date range
  const endDate = new Date()
  const startDate = new Date()
  startDate.setMonth(startDate.getMonth() - lookbackMonths)

  console.log(`Analyzing patterns from ${startDate.toISOString()} to ${endDate.toISOString()}`)

  // Fetch historical transactions
  let query = supabaseClient
    .from('transactions')
    .select('*')
    .eq('project_id', projectId)
    .gte('created_at', startDate.toISOString())
    .lte('created_at', endDate.toISOString())
    .not('counterparty', 'is', null)
    .not('suggested_debit_account', 'is', null)

  if (mandateId) {
    query = query.eq('mandate_id', mandateId)
  }

  const { data: transactions, error: txError } = await query

  if (txError) {
    throw new Error(`Failed to fetch transactions: ${txError.message}`)
  }

  if (!transactions || transactions.length === 0) {
    return new Response(
      JSON.stringify({
        success: true,
        patterns: [],
        statistics: {
          totalPatterns: 0,
          highReliability: 0,
          mediumReliability: 0,
          lowReliability: 0,
          avgFrequency: 0,
          coverageRate: 0
        },
        recommendations: ['No historical data available. Start processing transactions to build patterns.']
      }),
      { headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    )
  }

  // Group transactions by counterparty and account
  const patternMap = new Map<string, HistoricalPattern>()

  for (const tx of transactions) {
    const key = `${tx.counterparty}|${tx.suggested_debit_account}`
    
    if (!patternMap.has(key)) {
      patternMap.set(key, {
        counterparty: tx.counterparty,
        suggestedDebitAccount: tx.suggested_debit_account,
        suggestedCreditAccount: tx.suggested_credit_account || '',
        frequency: 0,
        avgConfidence: 0,
        confidenceVariance: 0,
        firstSeen: tx.created_at,
        lastSeen: tx.created_at,
        avgAmount: 0,
        amountVariance: 0,
        vatRate: tx.vat_rate || 8.1,
        accountName: tx.account_name || ''
      })
    }

    const pattern = patternMap.get(key)!
    pattern.frequency++
    pattern.avgConfidence += tx.ai_confidence || 0
    pattern.avgAmount += Math.abs(tx.amount || 0)
    
    if (new Date(tx.created_at) < new Date(pattern.firstSeen)) {
      pattern.firstSeen = tx.created_at
    }
    if (new Date(tx.created_at) > new Date(pattern.lastSeen)) {
      pattern.lastSeen = tx.created_at
    }
  }

  // Calculate averages and build statistical rules
  const statisticalRules: StatisticalRule[] = []

  for (const [key, pattern] of patternMap.entries()) {
    if (pattern.frequency < minFrequency) {
      continue
    }

    // Calculate averages
    pattern.avgConfidence = pattern.avgConfidence / pattern.frequency
    pattern.avgAmount = pattern.avgAmount / pattern.frequency

    // Calculate variance for confidence (simplified)
    let confidenceSum = 0
    let amountSum = 0
    const relatedTxs = transactions.filter(
      tx => tx.counterparty === pattern.counterparty && 
            tx.suggested_debit_account === pattern.suggestedDebitAccount
    )

    for (const tx of relatedTxs) {
      confidenceSum += Math.pow((tx.ai_confidence || 0) - pattern.avgConfidence, 2)
      amountSum += Math.pow(Math.abs(tx.amount || 0) - pattern.avgAmount, 2)
    }

    pattern.confidenceVariance = Math.sqrt(confidenceSum / pattern.frequency)
    pattern.amountVariance = Math.sqrt(amountSum / pattern.frequency)

    // Calculate reliability score (0-100)
    const reliability = calculateReliability(pattern)

    // Determine trend direction
    const trendDirection = determineTrend(relatedTxs)

    // Get amount range
    const amounts = relatedTxs.map(tx => Math.abs(tx.amount || 0))
    const amountRange = {
      min: Math.min(...amounts),
      max: Math.max(...amounts),
      avg: pattern.avgAmount
    }

    statisticalRules.push({
      counterparty: pattern.counterparty,
      account: pattern.suggestedDebitAccount,
      accountName: pattern.accountName,
      confidence: Math.min(99, Math.round(pattern.avgConfidence + (reliability / 10))),
      frequency: pattern.frequency,
      reliability,
      vatRate: pattern.vatRate,
      amountRange,
      lastUsed: pattern.lastSeen,
      trendDirection
    })
  }

  // Sort by reliability and frequency
  statisticalRules.sort((a, b) => {
    if (b.reliability !== a.reliability) {
      return b.reliability - a.reliability
    }
    return b.frequency - a.frequency
  })

  // Calculate statistics
  const statistics = {
    totalPatterns: statisticalRules.length,
    highReliability: statisticalRules.filter(r => r.reliability >= 90).length,
    mediumReliability: statisticalRules.filter(r => r.reliability >= 70 && r.reliability < 90).length,
    lowReliability: statisticalRules.filter(r => r.reliability < 70).length,
    avgFrequency: statisticalRules.reduce((sum, r) => sum + r.frequency, 0) / statisticalRules.length || 0,
    coverageRate: (statisticalRules.reduce((sum, r) => sum + r.frequency, 0) / transactions.length) * 100
  }

  // Generate recommendations
  const recommendations = generateRecommendations(statisticalRules, statistics, transactions.length)

  // Store patterns in transaction_patterns table for future use
  await storePatterns(supabaseClient, projectId, statisticalRules)

  const result: PatternAnalysisResult = {
    patterns: statisticalRules,
    statistics,
    recommendations
  }

  return new Response(
    JSON.stringify({
      success: true,
      result
    }),
    { headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
  )
}

/**
 * Get the best matching pattern for a specific transaction
 */
async function getPatternForTransaction(req: Request, supabaseClient: any, corsHeaders: any) {
  const { projectId, counterparty, amount, description } = await req.json()

  // Fetch matching patterns from transaction_patterns table
  const { data: patterns, error } = await supabaseClient
    .from('transaction_patterns')
    .select('*')
    .eq('project_id', projectId)
    .ilike('counterparty', `%${counterparty}%`)
    .gte('confidence', 70)
    .order('confidence', { ascending: false })
    .order('frequency_count', { ascending: false })
    .limit(10)

  if (error || !patterns || patterns.length === 0) {
    return new Response(
      JSON.stringify({
        success: false,
        message: 'No matching patterns found'
      }),
      { headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    )
  }

  // Find best match based on counterparty similarity and description
  let bestMatch = patterns[0]
  let bestScore = 0

  for (const pattern of patterns) {
    const score = calculateMatchScore(pattern, counterparty, description, amount)
    if (score > bestScore) {
      bestScore = score
      bestMatch = pattern
    }
  }

  return new Response(
    JSON.stringify({
      success: true,
      pattern: {
        accountNumber: bestMatch.account,
        accountName: bestMatch.account_name,
        confidence: bestMatch.confidence,
        vatRate: bestMatch.vat_rate,
        vatApplicable: bestMatch.vat_rate > 0,
        reasoning: `Historical pattern match: ${bestMatch.counterparty} → ${bestMatch.account} (used ${bestMatch.frequency_count} times, ${bestMatch.confidence}% confidence)`,
        source: 'historical_pattern',
        matchScore: bestScore
      }
    }),
    { headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
  )
}

/**
 * Refresh pattern cache by re-analyzing historical data
 */
async function refreshPatternCache(req: Request, supabaseClient: any, corsHeaders: any) {
  const { projectId } = await req.json()

  // Trigger re-analysis
  const analysisUrl = new URL(req.url)
  analysisUrl.searchParams.set('action', 'analyze')
  analysisUrl.searchParams.set('projectId', projectId)

  return await analyzeHistoricalPatterns(
    new Request(analysisUrl.toString(), { method: 'GET', headers: req.headers }),
    supabaseClient,
    corsHeaders
  )
}

/**
 * Analyze trends in transaction patterns over time
 */
async function analyzeTrends(req: Request, supabaseClient: any, corsHeaders: any) {
  const url = new URL(req.url)
  const projectId = url.searchParams.get('projectId')
  const counterparty = url.searchParams.get('counterparty')

  // Fetch transactions for the counterparty over the last 12 months
  const endDate = new Date()
  const startDate = new Date()
  startDate.setMonth(startDate.getMonth() - 12)

  const { data: transactions, error } = await supabaseClient
    .from('transactions')
    .select('*')
    .eq('project_id', projectId)
    .ilike('counterparty', `%${counterparty}%`)
    .gte('created_at', startDate.toISOString())
    .order('created_at', { ascending: true })

  if (error || !transactions || transactions.length === 0) {
    return new Response(
      JSON.stringify({
        success: false,
        message: 'No transaction data available for trend analysis'
      }),
      { headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    )
  }

  // Group by month
  const monthlyData = new Map<string, { count: number, totalAmount: number, avgConfidence: number }>()

  for (const tx of transactions) {
    const month = new Date(tx.created_at).toISOString().substring(0, 7) // YYYY-MM
    
    if (!monthlyData.has(month)) {
      monthlyData.set(month, { count: 0, totalAmount: 0, avgConfidence: 0 })
    }

    const data = monthlyData.get(month)!
    data.count++
    data.totalAmount += Math.abs(tx.amount || 0)
    data.avgConfidence += tx.ai_confidence || 0
  }

  // Calculate averages
  const trends = Array.from(monthlyData.entries()).map(([month, data]) => ({
    month,
    count: data.count,
    totalAmount: data.totalAmount,
    avgAmount: data.totalAmount / data.count,
    avgConfidence: data.avgConfidence / data.count
  }))

  // Determine overall trend
  const firstHalf = trends.slice(0, Math.floor(trends.length / 2))
  const secondHalf = trends.slice(Math.floor(trends.length / 2))

  const firstHalfAvg = firstHalf.reduce((sum, t) => sum + t.count, 0) / firstHalf.length
  const secondHalfAvg = secondHalf.reduce((sum, t) => sum + t.count, 0) / secondHalf.length

  const trendDirection = secondHalfAvg > firstHalfAvg * 1.1 ? 'increasing' :
                         secondHalfAvg < firstHalfAvg * 0.9 ? 'decreasing' : 'stable'

  return new Response(
    JSON.stringify({
      success: true,
      trends,
      summary: {
        totalTransactions: transactions.length,
        trendDirection,
        avgMonthlyCount: trends.reduce((sum, t) => sum + t.count, 0) / trends.length,
        avgMonthlyAmount: trends.reduce((sum, t) => sum + t.totalAmount, 0) / trends.length
      }
    }),
    { headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
  )
}

/**
 * Calculate reliability score for a pattern (0-100)
 */
function calculateReliability(pattern: HistoricalPattern): number {
  let score = 0

  // Frequency score (max 40 points)
  score += Math.min(40, pattern.frequency * 2)

  // Confidence score (max 30 points)
  score += Math.min(30, pattern.avgConfidence / 3)

  // Consistency score based on low variance (max 20 points)
  const consistencyScore = Math.max(0, 20 - pattern.confidenceVariance)
  score += consistencyScore

  // Recency score (max 10 points)
  const daysSinceLastSeen = (new Date().getTime() - new Date(pattern.lastSeen).getTime()) / (1000 * 60 * 60 * 24)
  const recencyScore = Math.max(0, 10 - (daysSinceLastSeen / 30))
  score += recencyScore

  return Math.min(100, Math.round(score))
}

/**
 * Determine trend direction for a set of transactions
 */
function determineTrend(transactions: any[]): 'stable' | 'increasing' | 'decreasing' {
  if (transactions.length < 4) {
    return 'stable'
  }

  const sorted = transactions.sort((a, b) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime())
  const midpoint = Math.floor(sorted.length / 2)
  const firstHalf = sorted.slice(0, midpoint)
  const secondHalf = sorted.slice(midpoint)

  const firstHalfCount = firstHalf.length
  const secondHalfCount = secondHalf.length

  if (secondHalfCount > firstHalfCount * 1.2) {
    return 'increasing'
  } else if (secondHalfCount < firstHalfCount * 0.8) {
    return 'decreasing'
  }

  return 'stable'
}

/**
 * Calculate match score between pattern and transaction
 */
function calculateMatchScore(pattern: any, counterparty: string, description: string, amount: number): number {
  let score = 0

  // Exact counterparty match
  if (pattern.counterparty.toLowerCase() === counterparty.toLowerCase()) {
    score += 50
  } else if (counterparty.toLowerCase().includes(pattern.counterparty.toLowerCase()) ||
             pattern.counterparty.toLowerCase().includes(counterparty.toLowerCase())) {
    score += 30
  }

  // Description pattern match
  if (description && pattern.description_pattern) {
    const descWords = description.toLowerCase().split(/\s+/)
    const patternWords = pattern.description_pattern.toLowerCase().split(/\s+/)
    const matchingWords = descWords.filter(w => patternWords.includes(w)).length
    score += Math.min(30, matchingWords * 10)
  }

  // Confidence bonus
  score += pattern.confidence / 5

  return Math.min(100, score)
}

/**
 * Generate recommendations based on pattern analysis
 */
function generateRecommendations(rules: StatisticalRule[], statistics: any, totalTransactions: number): string[] {
  const recommendations: string[] = []

  if (statistics.coverageRate < 50) {
    recommendations.push(`Low pattern coverage (${statistics.coverageRate.toFixed(1)}%). Consider manually reviewing and correcting more transactions to build stronger patterns.`)
  }

  if (statistics.highReliability < statistics.totalPatterns * 0.3) {
    recommendations.push(`Only ${statistics.highReliability} patterns have high reliability. Focus on confirming repetitive transactions to increase reliability.`)
  }

  const topPatterns = rules.slice(0, 5)
  if (topPatterns.length > 0) {
    recommendations.push(`Top patterns: ${topPatterns.map(p => `${p.counterparty} (${p.frequency}x)`).join(', ')}`)
  }

  if (statistics.avgFrequency < 5) {
    recommendations.push(`Average pattern frequency is low (${statistics.avgFrequency.toFixed(1)}). More historical data will improve accuracy.`)
  }

  return recommendations
}

/**
 * Store patterns in transaction_patterns table
 */
async function storePatterns(supabaseClient: any, projectId: string, rules: StatisticalRule[]) {
  for (const rule of rules) {
    // Check if pattern already exists
    const { data: existing } = await supabaseClient
      .from('transaction_patterns')
      .select('id')
      .eq('project_id', projectId)
      .eq('counterparty', rule.counterparty)
      .eq('account', rule.account)
      .maybeSingle()

    if (existing) {
      // Update existing pattern
      await supabaseClient
        .from('transaction_patterns')
        .update({
          confidence: rule.confidence,
          frequency_count: rule.frequency,
          vat_rate: rule.vatRate,
          last_seen: rule.lastUsed,
          updated_at: new Date().toISOString()
        })
        .eq('id', existing.id)
    } else {
      // Insert new pattern
      await supabaseClient
        .from('transaction_patterns')
        .insert({
          project_id: projectId,
          counterparty: rule.counterparty,
          description_pattern: rule.counterparty,
          account: rule.account,
          account_name: rule.accountName,
          vat_rate: rule.vatRate,
          confidence: rule.confidence,
          frequency_count: rule.frequency,
          last_seen: rule.lastUsed,
          learned_from: 'historical_analysis'
        })
    }
  }
}

