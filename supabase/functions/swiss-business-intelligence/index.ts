// =====================================================
// Swiss Business Context Intelligence
// Implements Phase 4: Swiss Business Context Intelligence (+10% Accuracy)
// =====================================================

/// <reference types="https://esm.sh/@supabase/functions-js/src/edge-runtime.d.ts" />

import { serve } from "https://deno.land/std@0.168.0/http/server.ts"
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'

// Comprehensive Swiss Business Rules Database
const SWISS_BUSINESS_RULES = {
  // VAT Patterns
  vatPatterns: {
    '8.1': {
      code: 'BZB81',
      name: 'Standard Rate',
      applicableTo: [
        'Most goods and services',
        'IT services',
        'Digital advertising',
        'Telecommunications',
        'Office supplies',
        'Fuel and transport'
      ],
      exceptions: ['Exports', 'Financial services', 'Medical services', 'Education']
    },
    '2.6': {
      code: 'BZB26',
      name: 'Reduced Rate',
      applicableTo: [
        'Food and beverages',
        'Books and newspapers',
        'Medicine and medical devices',
        'Cultural events'
      ],
      exceptions: []
    },
    '3.8': {
      code: 'BZB38',
      name: 'Special Rate',
      applicableTo: [
        'Accommodation services',
        'Tourism services'
      ],
      exceptions: []
    },
    '0.0': {
      code: 'UN81',
      name: 'Exempt',
      applicableTo: [
        'Exports',
        'Financial services',
        'Insurance',
        'Medical services',
        'Education',
        'Government payments',
        'Social security',
        'Private expenses'
      ],
      exceptions: []
    }
  },

  // Business Types and Their Typical Accounts
  businessTypes: {
    'e-commerce': {
      revenueAccounts: ['3200', '3210', '3220'],
      commonExpenses: {
        '6600': 'Digital advertising (Facebook, Google, TikTok)',
        '6700': 'IT services (Shopify, payment processors)',
        '6300': 'Logistics and shipping',
        '6500': 'Packaging materials',
        '4200': 'Product purchases'
      },
      vatRate: 8.1,
      seasonalPatterns: {
        'q4': 'High sales (holiday season)',
        'q1': 'Post-holiday returns and inventory restocking',
        'q2': 'Moderate sales',
        'q3': 'Summer slowdown'
      }
    },
    'service': {
      revenueAccounts: ['3200'],
      commonExpenses: {
        '6200': 'Consulting and professional services',
        '6700': 'IT and software',
        '6500': 'Office supplies',
        '5000': 'Salaries'
      },
      vatRate: 8.1,
      seasonalPatterns: {}
    },
    'retail': {
      revenueAccounts: ['3200'],
      commonExpenses: {
        '4200': 'Inventory purchases',
        '6500': 'Store supplies',
        '6710': 'Rent and utilities'
      },
      vatRate: 8.1,
      seasonalPatterns: {}
    }
  },

  // Seasonal Patterns
  seasonalPatterns: {
    'q1': {
      expectedAccounts: ['6300', '4200'],  // New year supplies, inventory restocking
      description: 'Post-holiday period, inventory restocking'
    },
    'q2': {
      expectedAccounts: ['6600', '6700'],  // Marketing push, IT upgrades
      description: 'Spring marketing campaigns, system upgrades'
    },
    'q3': {
      expectedAccounts: ['6500', '6710'],  // Summer maintenance
      description: 'Summer period, maintenance activities'
    },
    'q4': {
      expectedAccounts: ['6600', '4200'],  // Holiday marketing, inventory buildup
      description: 'Holiday season, increased marketing and inventory'
    }
  },

  // Amount-Based Classification Rules
  amountThresholds: {
    revenue: {
      'direktvertrieb': { min: 0, max: 100, account: '3220', description: 'Handelsertrag Direktvertrieb' },
      'kmu': { min: 100, max: 3000, account: '3210', description: 'Handelsertrag KMU' },
      'grosskunden': { min: 3000, max: Infinity, account: '3200', description: 'Verkaufserlöse' }
    },
    expenses: {
      'micro': { min: 0, max: 50, likelihood: 'private', confidence: 70 },
      'small': { min: 50, max: 500, likelihood: 'business', confidence: 80 },
      'medium': { min: 500, max: 5000, likelihood: 'business', confidence: 90 },
      'large': { min: 5000, max: Infinity, likelihood: 'business', confidence: 95 }
    }
  },

  // Swiss Merchant Database
  merchantDatabase: {
    // Retailers
    'coop': { type: 'retail', category: 'food', account: '6500', vatRate: 2.6, confidence: 95 },
    'migros': { type: 'retail', category: 'food', account: '6500', vatRate: 2.6, confidence: 95 },
    'manor': { type: 'retail', category: 'general', account: '6500', vatRate: 8.1, confidence: 90 },
    'ikea': { type: 'retail', category: 'furniture', account: '6400', vatRate: 8.1, confidence: 95 },
    'digitec': { type: 'retail', category: 'electronics', account: '6500', vatRate: 8.1, confidence: 95 },
    'galaxus': { type: 'retail', category: 'general', account: '6500', vatRate: 8.1, confidence: 95 },

    // Fuel Stations
    'agrola': { type: 'fuel', category: 'transport', account: '6710', vatRate: 8.1, confidence: 98 },
    'esso': { type: 'fuel', category: 'transport', account: '6710', vatRate: 8.1, confidence: 98 },
    'shell': { type: 'fuel', category: 'transport', account: '6710', vatRate: 8.1, confidence: 98 },
    'bp': { type: 'fuel', category: 'transport', account: '6710', vatRate: 8.1, confidence: 98 },

    // Restaurants/Food
    'mcdonalds': { type: 'restaurant', category: 'food', account: '6610', vatRate: 8.1, confidence: 85 },
    'starbucks': { type: 'restaurant', category: 'food', account: '6610', vatRate: 8.1, confidence: 85 },
    'tibits': { type: 'restaurant', category: 'food', account: '6610', vatRate: 8.1, confidence: 85 },

    // Telecommunications
    'swisscom': { type: 'telecom', category: 'communication', account: '6510', vatRate: 8.1, confidence: 98 },
    'sunrise': { type: 'telecom', category: 'communication', account: '6510', vatRate: 8.1, confidence: 98 },
    'salt': { type: 'telecom', category: 'communication', account: '6510', vatRate: 8.1, confidence: 98 },

    // Digital Services
    'google': { type: 'digital', category: 'advertising', account: '6600', vatRate: 8.1, confidence: 95 },
    'facebook': { type: 'digital', category: 'advertising', account: '6600', vatRate: 8.1, confidence: 95 },
    'meta': { type: 'digital', category: 'advertising', account: '6600', vatRate: 8.1, confidence: 95 },
    'tiktok': { type: 'digital', category: 'advertising', account: '6600', vatRate: 8.1, confidence: 95 },
    'amazon': { type: 'digital', category: 'advertising', account: '6600', vatRate: 8.1, confidence: 95 },

    // IT Services
    'shopify': { type: 'it', category: 'software', account: '6700', vatRate: 8.1, confidence: 95 },
    'microsoft': { type: 'it', category: 'software', account: '6700', vatRate: 8.1, confidence: 95 },
    'adobe': { type: 'it', category: 'software', account: '6700', vatRate: 8.1, confidence: 95 },
    'apple': { type: 'it', category: 'software', account: '6700', vatRate: 8.1, confidence: 90 },

    // Payment Providers
    'stripe': { type: 'payment', category: 'revenue', account: '3200', vatRate: 8.1, confidence: 98, isRevenue: true },
    'twint': { type: 'payment', category: 'revenue', account: '3200', vatRate: 8.1, confidence: 98, isRevenue: true },
    'paypal': { type: 'payment', category: 'revenue', account: '3200', vatRate: 8.1, confidence: 98, isRevenue: true },
    'postfinance': { type: 'payment', category: 'revenue', account: '3200', vatRate: 8.1, confidence: 98, isRevenue: true },

    // Government
    'steuerverwaltung': { type: 'government', category: 'tax', account: '5700', vatRate: 0.0, confidence: 99 },
    'ausgleichskasse': { type: 'government', category: 'social', account: '5700', vatRate: 0.0, confidence: 99 },

    // Personal/Entertainment
    'netflix': { type: 'entertainment', category: 'private', account: '2260', vatRate: 0.0, confidence: 95 },
    'spotify': { type: 'entertainment', category: 'private', account: '2260', vatRate: 0.0, confidence: 95 },
    'steam': { type: 'entertainment', category: 'private', account: '2260', vatRate: 0.0, confidence: 95 },
    'playstation': { type: 'entertainment', category: 'private', account: '2260', vatRate: 0.0, confidence: 95 }
  }
}

interface IntelligenceResult {
  classification: {
    accountNumber: string
    accountName: string
    confidence: number
    vatRate: number
    vatCode: string
    reasoning: string
  }
  context: {
    merchantType?: string
    businessCategory?: string
    seasonalContext?: string
    amountCategory?: string
    vatJustification: string
  }
  recommendations: string[]
  flags: string[]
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

    const { transaction, projectId } = await req.json()

    const result = await analyzeWithSwissContext(transaction, projectId, supabaseClient)

    return new Response(
      JSON.stringify({
        success: true,
        intelligence: result
      }),
      { headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    )
  } catch (error) {
    console.error('Error in swiss-business-intelligence function:', error)
    return new Response(
      JSON.stringify({ error: error.message }),
      { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    )
  }
})

/**
 * Analyze transaction with comprehensive Swiss business context
 */
async function analyzeWithSwissContext(
  transaction: any,
  projectId: string,
  supabaseClient: any
): Promise<IntelligenceResult> {
  const counterparty = (transaction.counterparty || '').toLowerCase()
  const description = transaction.description.toLowerCase()
  const amount = Math.abs(transaction.amount)
  const date = new Date(transaction.date)
  const type = transaction.type

  const context: any = {}
  const recommendations: string[] = []
  const flags: string[] = []

  // 1. Merchant Recognition
  const merchantInfo = recognizeMerchant(counterparty)
  if (merchantInfo) {
    context.merchantType = merchantInfo.type
    context.businessCategory = merchantInfo.category

    // For payment providers, check if it's revenue
    if (merchantInfo.isRevenue && type === 'CRDT') {
      const revenueAccount = getRevenueAccount(amount)
      return {
        classification: {
          accountNumber: revenueAccount.account,
          accountName: revenueAccount.description,
          confidence: 98,
          vatRate: 8.1,
          vatCode: 'BZB81',
          reasoning: `Payment provider revenue: ${counterparty} → ${revenueAccount.account} (${amount} CHF)`
        },
        context: {
          ...context,
          amountCategory: revenueAccount.min === 0 ? 'small' : revenueAccount.min === 100 ? 'medium' : 'large',
          vatJustification: 'Standard VAT rate applies to domestic sales'
        },
        recommendations: [
          'Verify that this is a genuine customer payment',
          'Check for any refunds or chargebacks'
        ],
        flags: []
      }
    }

    // For known merchants, use their classification
    return {
      classification: {
        accountNumber: merchantInfo.account,
        accountName: getAccountName(merchantInfo.account),
        confidence: merchantInfo.confidence,
        vatRate: merchantInfo.vatRate,
        vatCode: getVatCode(merchantInfo.vatRate),
        reasoning: `Known Swiss merchant: ${counterparty} → ${merchantInfo.account}`
      },
      context: {
        ...context,
        vatJustification: getVatJustification(merchantInfo.vatRate, merchantInfo.category)
      },
      recommendations: [
        `This is a recognized ${merchantInfo.type} merchant`,
        `Typical VAT rate: ${merchantInfo.vatRate}%`
      ],
      flags: []
    }
  }

  // 2. Seasonal Context Analysis
  const quarter = Math.floor((date.getMonth()) / 3) + 1
  const seasonalInfo = SWISS_BUSINESS_RULES.seasonalPatterns[`q${quarter}`]
  context.seasonalContext = seasonalInfo.description

  // 3. Amount-Based Classification
  const amountCategory = getAmountCategory(amount, type)
  context.amountCategory = amountCategory.category

  if (amountCategory.likelihood === 'private' && type === 'DBIT') {
    flags.push('possible_private_expense')
    recommendations.push(`Small amount (${amount} CHF) - verify if business or private expense`)
  }

  // 4. VAT Pattern Recognition
  const vatInfo = determineVatRate(transaction, context)
  context.vatJustification = vatInfo.justification

  // 5. Business Type Detection
  const businessType = detectBusinessType(counterparty, description)
  
  // 6. Generate classification
  const classification = generateClassification(
    transaction,
    context,
    merchantInfo,
    amountCategory,
    vatInfo,
    businessType
  )

  return {
    classification,
    context,
    recommendations,
    flags
  }
}

/**
 * Recognize Swiss merchant from counterparty name
 */
function recognizeMerchant(counterparty: string): any {
  for (const [merchant, info] of Object.entries(SWISS_BUSINESS_RULES.merchantDatabase)) {
    if (counterparty.includes(merchant)) {
      return info
    }
  }
  return null
}

/**
 * Get revenue account based on amount
 */
function getRevenueAccount(amount: number): any {
  const thresholds = SWISS_BUSINESS_RULES.amountThresholds.revenue
  
  if (amount < thresholds.kmu.min) {
    return thresholds.direktvertrieb
  } else if (amount < thresholds.grosskunden.min) {
    return thresholds.kmu
  } else {
    return thresholds.grosskunden
  }
}

/**
 * Get amount category
 */
function getAmountCategory(amount: number, type: string): any {
  if (type === 'CRDT') {
    return { category: 'revenue', likelihood: 'business', confidence: 95 }
  }

  const thresholds = SWISS_BUSINESS_RULES.amountThresholds.expenses

  if (amount < thresholds.small.min) {
    return { category: 'micro', ...thresholds.micro }
  } else if (amount < thresholds.medium.min) {
    return { category: 'small', ...thresholds.small }
  } else if (amount < thresholds.large.min) {
    return { category: 'medium', ...thresholds.medium }
  } else {
    return { category: 'large', ...thresholds.large }
  }
}

/**
 * Determine VAT rate based on context
 */
function determineVatRate(transaction: any, context: any): any {
  const counterparty = (transaction.counterparty || '').toLowerCase()
  const description = transaction.description.toLowerCase()

  // Government = 0% VAT
  if (counterparty.includes('steuerverwaltung') || 
      counterparty.includes('ausgleichskasse') ||
      counterparty.includes('ahv') || 
      counterparty.includes('iv')) {
    return {
      rate: 0.0,
      code: 'UN81',
      justification: 'Government payments are VAT exempt'
    }
  }

  // Food = 2.6% VAT
  if (context.businessCategory === 'food' && 
      (counterparty.includes('coop') || counterparty.includes('migros'))) {
    return {
      rate: 2.6,
      code: 'BZB26',
      justification: 'Reduced VAT rate for food and beverages'
    }
  }

  // Private expenses = 0% VAT
  if (context.businessCategory === 'private') {
    return {
      rate: 0.0,
      code: 'UN81',
      justification: 'Private expenses are not subject to input VAT'
    }
  }

  // Default = 8.1% VAT
  return {
    rate: 8.1,
    code: 'BZB81',
    justification: 'Standard VAT rate for most business transactions'
  }
}

/**
 * Detect business type from transaction details
 */
function detectBusinessType(counterparty: string, description: string): string {
  if (counterparty.includes('google') || counterparty.includes('facebook') || 
      counterparty.includes('tiktok') || description.includes('ad')) {
    return 'advertising'
  }

  if (counterparty.includes('shopify') || counterparty.includes('microsoft') || 
      counterparty.includes('adobe')) {
    return 'software'
  }

  if (counterparty.includes('swisscom') || counterparty.includes('sunrise')) {
    return 'telecom'
  }

  return 'general'
}

/**
 * Generate final classification
 */
function generateClassification(
  transaction: any,
  context: any,
  merchantInfo: any,
  amountCategory: any,
  vatInfo: any,
  businessType: string
): any {
  // If merchant is recognized, use that
  if (merchantInfo) {
    return {
      accountNumber: merchantInfo.account,
      accountName: getAccountName(merchantInfo.account),
      confidence: merchantInfo.confidence,
      vatRate: merchantInfo.vatRate,
      vatCode: getVatCode(merchantInfo.vatRate),
      reasoning: `Recognized merchant: ${transaction.counterparty}`
    }
  }

  // Otherwise, classify based on business type and context
  let account = '6800'  // Default: Diverse Aufwendungen
  let accountName = 'Diverse Aufwendungen'
  let confidence = 70

  if (businessType === 'advertising') {
    account = '6600'
    accountName = 'Werbeaufwand Digital'
    confidence = 90
  } else if (businessType === 'software') {
    account = '6700'
    accountName = 'Informatikaufwand'
    confidence = 90
  } else if (businessType === 'telecom') {
    account = '6510'
    accountName = 'Telefon, Internet'
    confidence = 90
  }

  return {
    accountNumber: account,
    accountName,
    confidence,
    vatRate: vatInfo.rate,
    vatCode: vatInfo.code,
    reasoning: `Business type: ${businessType}, Amount: ${transaction.amount} CHF`
  }
}

/**
 * Get account name from account number
 */
function getAccountName(accountNumber: string): string {
  const accounts: Record<string, string> = {
    '3200': 'Verkaufserlöse',
    '3210': 'Handelsertrag KMU',
    '3220': 'Handelsertrag Direktvertrieb',
    '4200': 'Einkauf Handelsware',
    '5000': 'Löhne',
    '5700': 'Steuern und Abgaben',
    '6200': 'Beratungsaufwand',
    '6300': 'Büro- und Verwaltungsaufwand',
    '6400': 'Büroeinrichtung',
    '6500': 'Büromaterial',
    '6510': 'Telefon, Internet',
    '6600': 'Werbeaufwand Digital',
    '6610': 'Werbeaufwand Print',
    '6700': 'Informatikaufwand',
    '6710': 'Fahrzeugaufwand',
    '6800': 'Diverse Aufwendungen',
    '2260': 'Privatentnahme'
  }

  return accounts[accountNumber] || 'Unknown'
}

/**
 * Get VAT code from rate
 */
function getVatCode(rate: number): string {
  if (rate === 8.1) return 'BZB81'
  if (rate === 2.6) return 'BZB26'
  if (rate === 3.8) return 'BZB38'
  return 'UN81'
}

/**
 * Get VAT justification
 */
function getVatJustification(rate: number, category: string): string {
  const vatPattern = SWISS_BUSINESS_RULES.vatPatterns[rate.toString()]
  if (vatPattern) {
    return `${vatPattern.name} (${rate}%): ${vatPattern.applicableTo[0]}`
  }
  return 'Standard business transaction'
}

