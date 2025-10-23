// =====================================================
// Enhanced ML Classifier for Swiss Accounting Automation
// Implements Phase 3: Advanced ML Models (+12% Accuracy)
// Uses GPT-4 with advanced feature engineering and ensemble approach
// =====================================================

/// <reference types="https://esm.sh/@supabase/functions-js/src/edge-runtime.d.ts" />

import { serve } from "https://deno.land/std@0.168.0/http/server.ts"
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'

interface Transaction {
  id?: string
  description: string
  amount: number
  currency: string
  type: 'CRDT' | 'DBIT'
  counterparty?: string
  date: string
  account?: string
  reference?: string
}

interface EnhancedFeatures {
  // Counterparty features
  counterpartyLength: number
  counterpartyWordCount: number
  counterpartyHasNumbers: boolean
  counterpartyIsKnown: boolean
  counterpartySimilarityScore: number
  
  // Amount features
  amountLog: number
  amountBucket: string  // 'micro' | 'small' | 'medium' | 'large' | 'xlarge'
  amountIsRound: boolean
  amountPattern: string  // 'recurring' | 'variable' | 'one-time'
  
  // Time features
  dayOfWeek: number
  month: number
  quarter: number
  isWeekend: boolean
  isMonthEnd: boolean
  isYearEnd: boolean
  
  // Swiss-specific features
  vatLikelihood: number  // 0-100
  businessType: string  // 'retail' | 'service' | 'government' | 'personal' | 'unknown'
  isPaymentProvider: boolean
  isGovernmentEntity: boolean
  isDigitalService: boolean
  
  // Description features
  descriptionLength: number
  descriptionWordCount: number
  hasInvoiceNumber: boolean
  hasDateInDescription: boolean
  keyTerms: string[]
  
  // Historical features
  historicalFrequency: number
  historicalConfidence: number
  lastSeenDaysAgo: number
}

interface ClassificationResult {
  accountNumber: string
  accountName: string
  confidence: number
  vatRate: number
  vatApplicable: boolean
  reasoning: string
  features: EnhancedFeatures
  modelScores: {
    gpt4: number
    rulesEngine: number
    historicalPattern: number
    ensemble: number
  }
  flags: string[]
  source: string
}

// Swiss business context
const SWISS_BUSINESS_CONTEXT = {
  paymentProviders: ['stripe', 'twint', 'paypal', 'postfinance', 'revolut'],
  governmentEntities: ['steuerverwaltung', 'ausgleichskasse', 'ahv', 'iv', 'eo', 'alv', 'mwst'],
  digitalServices: ['google', 'facebook', 'meta', 'microsoft', 'adobe', 'shopify', 'amazon', 'tiktok'],
  telecommunications: ['swisscom', 'sunrise', 'salt', 'upc'],
  retailers: ['coop', 'migros', 'manor', 'ikea', 'digitec', 'galaxus'],
  
  amountThresholds: {
    micro: 10,      // < 10 CHF
    small: 100,     // 10-100 CHF
    medium: 1000,   // 100-1000 CHF
    large: 10000,   // 1000-10000 CHF
    xlarge: 10000   // > 10000 CHF
  },
  
  vatRates: {
    standard: 8.1,
    reduced: 2.6,
    special: 3.8,
    exempt: 0.0
  }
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

    const { transaction, projectId, mandateId } = await req.json()

    // Extract enhanced features
    const features = await extractEnhancedFeatures(transaction, supabaseClient, projectId)

    // Run ensemble classification
    const result = await ensembleClassification(transaction, features, supabaseClient, projectId, mandateId)

    return new Response(
      JSON.stringify({
        success: true,
        classification: result
      }),
      { headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    )
  } catch (error) {
    console.error('Error in enhanced-ml-classifier function:', error)
    return new Response(
      JSON.stringify({ error: error.message }),
      { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    )
  }
})

/**
 * Extract enhanced features from transaction
 */
async function extractEnhancedFeatures(
  transaction: Transaction,
  supabaseClient: any,
  projectId: string
): Promise<EnhancedFeatures> {
  const counterparty = (transaction.counterparty || '').toLowerCase()
  const description = transaction.description.toLowerCase()
  const amount = Math.abs(transaction.amount)
  const date = new Date(transaction.date)

  // Counterparty features
  const counterpartyLength = counterparty.length
  const counterpartyWordCount = counterparty.split(/\s+/).length
  const counterpartyHasNumbers = /\d/.test(counterparty)

  // Check if counterparty is known
  const { data: knownPatterns } = await supabaseClient
    .from('transaction_patterns')
    .select('id, confidence, frequency_count, last_seen')
    .eq('project_id', projectId)
    .ilike('counterparty', `%${counterparty}%`)
    .limit(1)

  const counterpartyIsKnown = knownPatterns && knownPatterns.length > 0
  const historicalFrequency = knownPatterns?.[0]?.frequency_count || 0
  const historicalConfidence = knownPatterns?.[0]?.confidence || 0
  const lastSeenDaysAgo = knownPatterns?.[0]?.last_seen 
    ? Math.floor((Date.now() - new Date(knownPatterns[0].last_seen).getTime()) / (1000 * 60 * 60 * 24))
    : 999

  // Calculate similarity score with known counterparties
  const counterpartySimilarityScore = await calculateSimilarityScore(counterparty, supabaseClient, projectId)

  // Amount features
  const amountLog = Math.log1p(amount)
  const amountBucket = getAmountBucket(amount)
  const amountIsRound = amount % 10 === 0 || amount % 100 === 0
  const amountPattern = await determineAmountPattern(counterparty, amount, supabaseClient, projectId)

  // Time features
  const dayOfWeek = date.getDay()
  const month = date.getMonth() + 1
  const quarter = Math.floor((month - 1) / 3) + 1
  const isWeekend = dayOfWeek === 0 || dayOfWeek === 6
  const isMonthEnd = date.getDate() >= 25
  const isYearEnd = month === 12 && date.getDate() >= 20

  // Swiss-specific features
  const vatLikelihood = calculateVatLikelihood(transaction, counterparty, description)
  const businessType = detectBusinessType(counterparty, description, amount)
  const isPaymentProvider = SWISS_BUSINESS_CONTEXT.paymentProviders.some(p => counterparty.includes(p))
  const isGovernmentEntity = SWISS_BUSINESS_CONTEXT.governmentEntities.some(g => counterparty.includes(g))
  const isDigitalService = SWISS_BUSINESS_CONTEXT.digitalServices.some(d => counterparty.includes(d))

  // Description features
  const descriptionLength = description.length
  const descriptionWordCount = description.split(/\s+/).length
  const hasInvoiceNumber = /\b(invoice|rechnung|facture|nr|no|#)\s*\d+/i.test(description)
  const hasDateInDescription = /\d{1,2}[./-]\d{1,2}[./-]\d{2,4}/.test(description)
  const keyTerms = extractKeyTerms(description)

  return {
    counterpartyLength,
    counterpartyWordCount,
    counterpartyHasNumbers,
    counterpartyIsKnown,
    counterpartySimilarityScore,
    amountLog,
    amountBucket,
    amountIsRound,
    amountPattern,
    dayOfWeek,
    month,
    quarter,
    isWeekend,
    isMonthEnd,
    isYearEnd,
    vatLikelihood,
    businessType,
    isPaymentProvider,
    isGovernmentEntity,
    isDigitalService,
    descriptionLength,
    descriptionWordCount,
    hasInvoiceNumber,
    hasDateInDescription,
    keyTerms,
    historicalFrequency,
    historicalConfidence,
    lastSeenDaysAgo
  }
}

/**
 * Ensemble classification combining multiple approaches
 */
async function ensembleClassification(
  transaction: Transaction,
  features: EnhancedFeatures,
  supabaseClient: any,
  projectId: string,
  mandateId: string
): Promise<ClassificationResult> {
  const modelScores = {
    gpt4: 0,
    rulesEngine: 0,
    historicalPattern: 0,
    ensemble: 0
  }

  // 1. Historical Pattern Matching (if known counterparty)
  let historicalResult = null
  if (features.counterpartyIsKnown) {
    historicalResult = await getHistoricalPattern(transaction, supabaseClient, projectId)
    modelScores.historicalPattern = historicalResult?.confidence || 0
  }

  // 2. Rules Engine (Swiss-specific rules)
  const rulesResult = await applySwissRules(transaction, features)
  modelScores.rulesEngine = rulesResult?.confidence || 0

  // 3. GPT-4 Classification (with enhanced features)
  const gpt4Result = await gpt4Classification(transaction, features, supabaseClient, projectId)
  modelScores.gpt4 = gpt4Result?.confidence || 0

  // 4. Ensemble decision (weighted average)
  const weights = {
    historical: features.counterpartyIsKnown ? 0.4 : 0,
    rules: rulesResult ? 0.3 : 0,
    gpt4: 0.3
  }

  // Normalize weights
  const totalWeight = weights.historical + weights.rules + weights.gpt4
  weights.historical /= totalWeight
  weights.rules /= totalWeight
  weights.gpt4 /= totalWeight

  // Calculate ensemble score
  modelScores.ensemble = 
    (historicalResult?.confidence || 0) * weights.historical +
    (rulesResult?.confidence || 0) * weights.rules +
    (gpt4Result?.confidence || 0) * weights.gpt4

  // Select best classification
  let finalResult: ClassificationResult
  
  if (historicalResult && historicalResult.confidence >= 90) {
    finalResult = { ...historicalResult, source: 'historical_pattern' }
  } else if (rulesResult && rulesResult.confidence >= 95) {
    finalResult = { ...rulesResult, source: 'rules_engine' }
  } else if (gpt4Result) {
    finalResult = { ...gpt4Result, source: 'gpt4_enhanced' }
  } else {
    finalResult = rulesResult || gpt4Result || historicalResult || {
      accountNumber: '6800',
      accountName: 'Diverse Aufwendungen',
      confidence: 50,
      vatRate: 8.1,
      vatApplicable: true,
      reasoning: 'No confident classification found, defaulting to miscellaneous expenses',
      features,
      modelScores,
      flags: ['requires_manual_review', 'low_confidence'],
      source: 'fallback'
    }
  }

  finalResult.features = features
  finalResult.modelScores = modelScores

  return finalResult
}

/**
 * Get historical pattern for transaction
 */
async function getHistoricalPattern(transaction: Transaction, supabaseClient: any, projectId: string) {
  const { data: patterns } = await supabaseClient
    .from('transaction_patterns')
    .select('*')
    .eq('project_id', projectId)
    .ilike('counterparty', `%${transaction.counterparty}%`)
    .gte('confidence', 70)
    .order('confidence', { ascending: false })
    .limit(1)

  if (!patterns || patterns.length === 0) {
    return null
  }

  const pattern = patterns[0]
  return {
    accountNumber: pattern.account,
    accountName: pattern.account_name,
    confidence: pattern.confidence,
    vatRate: pattern.vat_rate,
    vatApplicable: pattern.vat_rate > 0,
    reasoning: `Historical pattern: ${pattern.counterparty} → ${pattern.account} (${pattern.frequency_count} times)`,
    flags: []
  }
}

/**
 * Apply Swiss-specific business rules
 */
async function applySwissRules(transaction: Transaction, features: EnhancedFeatures) {
  const counterparty = (transaction.counterparty || '').toLowerCase()
  const description = transaction.description.toLowerCase()
  const amount = Math.abs(transaction.amount)

  // Government entities
  if (features.isGovernmentEntity) {
    return {
      accountNumber: '5700',
      accountName: 'Steuern und Abgaben',
      confidence: 98,
      vatRate: 0.0,
      vatApplicable: false,
      reasoning: 'Government entity detected - taxes and social security',
      flags: []
    }
  }

  // Payment providers (revenue)
  if (features.isPaymentProvider && transaction.type === 'CRDT') {
    const revenueAccount = amount < 100 ? '3220' : amount < 3000 ? '3210' : '3200'
    return {
      accountNumber: revenueAccount,
      accountName: 'Verkaufserlöse',
      confidence: 95,
      vatRate: 8.1,
      vatApplicable: true,
      reasoning: `Payment provider revenue: ${amount} CHF → ${revenueAccount}`,
      flags: []
    }
  }

  // Digital advertising
  if (features.isDigitalService && (description.includes('ad') || description.includes('werbung'))) {
    return {
      accountNumber: '6600',
      accountName: 'Werbeaufwand Digital',
      confidence: 95,
      vatRate: 8.1,
      vatApplicable: true,
      reasoning: 'Digital advertising service detected',
      flags: []
    }
  }

  // IT/Software services
  if (features.isDigitalService) {
    return {
      accountNumber: '6700',
      accountName: 'Informatikaufwand',
      confidence: 92,
      vatRate: 8.1,
      vatApplicable: true,
      reasoning: 'IT/Software service detected',
      flags: []
    }
  }

  return null
}

/**
 * GPT-4 classification with enhanced features
 */
async function gpt4Classification(
  transaction: Transaction,
  features: EnhancedFeatures,
  supabaseClient: any,
  projectId: string
) {
  const openaiApiKey = Deno.env.get('OPENAI_API_KEY')
  if (!openaiApiKey) {
    console.error('OpenAI API key not found')
    return null
  }

  const prompt = `You are a Swiss CPA specializing in Togeco/Plastic-free living GmbH accounting.

TRANSACTION:
- Counterparty: ${transaction.counterparty}
- Description: ${transaction.description}
- Amount: ${transaction.amount} ${transaction.currency}
- Type: ${transaction.type === 'CRDT' ? 'Income' : 'Expense'}
- Date: ${transaction.date}

ENHANCED FEATURES:
- Business Type: ${features.businessType}
- VAT Likelihood: ${features.vatLikelihood}%
- Known Counterparty: ${features.counterpartyIsKnown ? 'Yes' : 'No'}
- Historical Frequency: ${features.historicalFrequency}
- Amount Bucket: ${features.amountBucket}
- Key Terms: ${features.keyTerms.join(', ')}

Classify this transaction according to Swiss GAAP FER and provide:
1. Account number (4 digits)
2. Account name
3. Confidence (0-100)
4. VAT rate (0.0, 2.6, 3.8, or 8.1)
5. Reasoning

Respond in JSON format only.`

  try {
    const response = await fetch('https://api.openai.com/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${openaiApiKey}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        model: 'gpt-4',
        messages: [
          { role: 'system', content: 'You are a Swiss CPA. Respond only with valid JSON.' },
          { role: 'user', content: prompt }
        ],
        temperature: 0.1,
        max_tokens: 500
      })
    })

    const data = await response.json()
    const content = data.choices?.[0]?.message?.content

    if (!content) {
      return null
    }

    const classification = JSON.parse(content)

    return {
      accountNumber: classification.accountNumber || classification.account_number,
      accountName: classification.accountName || classification.account_name,
      confidence: classification.confidence,
      vatRate: classification.vatRate || classification.vat_rate,
      vatApplicable: (classification.vatRate || classification.vat_rate) > 0,
      reasoning: classification.reasoning,
      flags: classification.confidence < 70 ? ['low_confidence'] : []
    }
  } catch (error) {
    console.error('GPT-4 classification error:', error)
    return null
  }
}

// Helper functions

function getAmountBucket(amount: number): string {
  if (amount < SWISS_BUSINESS_CONTEXT.amountThresholds.micro) return 'micro'
  if (amount < SWISS_BUSINESS_CONTEXT.amountThresholds.small) return 'small'
  if (amount < SWISS_BUSINESS_CONTEXT.amountThresholds.medium) return 'medium'
  if (amount < SWISS_BUSINESS_CONTEXT.amountThresholds.large) return 'large'
  return 'xlarge'
}

async function determineAmountPattern(
  counterparty: string,
  amount: number,
  supabaseClient: any,
  projectId: string
): Promise<string> {
  const { data: history } = await supabaseClient
    .from('transactions')
    .select('amount')
    .eq('project_id', projectId)
    .ilike('counterparty', `%${counterparty}%`)
    .limit(10)

  if (!history || history.length < 3) {
    return 'one-time'
  }

  const amounts = history.map((h: any) => Math.abs(h.amount))
  const variance = calculateVariance(amounts)

  if (variance < 1) {
    return 'recurring'
  } else {
    return 'variable'
  }
}

function calculateVariance(numbers: number[]): number {
  const mean = numbers.reduce((a, b) => a + b, 0) / numbers.length
  const squaredDiffs = numbers.map(n => Math.pow(n - mean, 2))
  return Math.sqrt(squaredDiffs.reduce((a, b) => a + b, 0) / numbers.length)
}

function calculateVatLikelihood(transaction: Transaction, counterparty: string, description: string): number {
  let likelihood = 50  // Base likelihood

  // Government entities = 0% VAT
  if (SWISS_BUSINESS_CONTEXT.governmentEntities.some(g => counterparty.includes(g))) {
    return 0
  }

  // Business transactions = high VAT likelihood
  if (transaction.type === 'DBIT') {
    likelihood += 30
  }

  // Digital services = high VAT likelihood
  if (SWISS_BUSINESS_CONTEXT.digitalServices.some(d => counterparty.includes(d))) {
    likelihood += 20
  }

  return Math.min(100, likelihood)
}

function detectBusinessType(counterparty: string, description: string, amount: number): string {
  if (SWISS_BUSINESS_CONTEXT.governmentEntities.some(g => counterparty.includes(g))) {
    return 'government'
  }

  if (SWISS_BUSINESS_CONTEXT.retailers.some(r => counterparty.includes(r))) {
    return 'retail'
  }

  if (SWISS_BUSINESS_CONTEXT.digitalServices.some(d => counterparty.includes(d))) {
    return 'service'
  }

  if (description.includes('netflix') || description.includes('spotify') || description.includes('gaming')) {
    return 'personal'
  }

  return 'unknown'
}

function extractKeyTerms(description: string): string[] {
  const stopWords = ['the', 'and', 'for', 'von', 'der', 'die', 'das', 'und', 'für']
  const words = description.toLowerCase()
    .replace(/[^a-z0-9\s]/g, '')
    .split(/\s+/)
    .filter(w => w.length > 3 && !stopWords.includes(w))

  return words.slice(0, 5)
}

async function calculateSimilarityScore(counterparty: string, supabaseClient: any, projectId: string): Promise<number> {
  const { data: knownCounterparties } = await supabaseClient
    .from('transaction_patterns')
    .select('counterparty')
    .eq('project_id', projectId)
    .limit(100)

  if (!knownCounterparties || knownCounterparties.length === 0) {
    return 0
  }

  let maxSimilarity = 0
  for (const known of knownCounterparties) {
    const similarity = calculateStringSimilarity(counterparty, known.counterparty)
    if (similarity > maxSimilarity) {
      maxSimilarity = similarity
    }
  }

  return Math.round(maxSimilarity * 100)
}

function calculateStringSimilarity(str1: string, str2: string): number {
  const longer = str1.length > str2.length ? str1 : str2
  const shorter = str1.length > str2.length ? str2 : str1

  if (longer.length === 0) {
    return 1.0
  }

  const editDistance = levenshteinDistance(longer, shorter)
  return (longer.length - editDistance) / longer.length
}

function levenshteinDistance(str1: string, str2: string): number {
  const matrix: number[][] = []

  for (let i = 0; i <= str2.length; i++) {
    matrix[i] = [i]
  }

  for (let j = 0; j <= str1.length; j++) {
    matrix[0][j] = j
  }

  for (let i = 1; i <= str2.length; i++) {
    for (let j = 1; j <= str1.length; j++) {
      if (str2.charAt(i - 1) === str1.charAt(j - 1)) {
        matrix[i][j] = matrix[i - 1][j - 1]
      } else {
        matrix[i][j] = Math.min(
          matrix[i - 1][j - 1] + 1,
          matrix[i][j - 1] + 1,
          matrix[i - 1][j] + 1
        )
      }
    }
  }

  return matrix[str2.length][str1.length]
}

