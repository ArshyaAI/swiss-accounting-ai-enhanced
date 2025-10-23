// =====================================================
// Test Script for Enhanced Classification System
// Validates all components and measures performance
// =====================================================

import { createClient } from '@supabase/supabase-js'

// Test configuration
const SUPABASE_URL = process.env.SUPABASE_URL || 'your-supabase-url'
const SUPABASE_ANON_KEY = process.env.SUPABASE_ANON_KEY || 'your-anon-key'

const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY)

// Test transactions covering various scenarios
const TEST_TRANSACTIONS = [
  {
    name: 'Payment Provider Revenue (Small)',
    transaction: {
      description: 'TWINT Payment from Customer',
      amount: 45.50,
      currency: 'CHF',
      type: 'CRDT',
      counterparty: 'TWINT Acquiring AG',
      date: '2024-10-15'
    },
    expected: {
      account: '3220',
      vatRate: 8.1,
      minConfidence: 95
    }
  },
  {
    name: 'Payment Provider Revenue (Medium)',
    transaction: {
      description: 'Stripe Payment Settlement',
      amount: 1250.00,
      currency: 'CHF',
      type: 'CRDT',
      counterparty: 'Stripe Payments UK Ltd',
      date: '2024-10-15'
    },
    expected: {
      account: '3210',
      vatRate: 8.1,
      minConfidence: 95
    }
  },
  {
    name: 'Payment Provider Revenue (Large)',
    transaction: {
      description: 'PayPal Settlement',
      amount: 5500.00,
      currency: 'CHF',
      type: 'CRDT',
      counterparty: 'PayPal PTE Ltd',
      date: '2024-10-15'
    },
    expected: {
      account: '3200',
      vatRate: 8.1,
      minConfidence: 95
    }
  },
  {
    name: 'Government Tax Payment',
    transaction: {
      description: 'MWST Zahlung Q3 2024',
      amount: -2500.00,
      currency: 'CHF',
      type: 'DBIT',
      counterparty: 'Eidgenössische Steuerverwaltung',
      date: '2024-10-01'
    },
    expected: {
      account: '5700',
      vatRate: 0.0,
      minConfidence: 98
    }
  },
  {
    name: 'Social Security Payment',
    transaction: {
      description: 'AHV/IV/EO Beitrag September',
      amount: -1200.00,
      currency: 'CHF',
      type: 'DBIT',
      counterparty: 'Ausgleichskasse des Kantons Bern',
      date: '2024-10-05'
    },
    expected: {
      account: '5700',
      vatRate: 0.0,
      minConfidence: 98
    }
  },
  {
    name: 'Digital Advertising - Facebook',
    transaction: {
      description: 'Facebook Ads Campaign October',
      amount: -850.00,
      currency: 'CHF',
      type: 'DBIT',
      counterparty: 'Meta Platforms Ireland Limited',
      date: '2024-10-10'
    },
    expected: {
      account: '6600',
      vatRate: 8.1,
      minConfidence: 90
    }
  },
  {
    name: 'Digital Advertising - Google',
    transaction: {
      description: 'Google Ads Spend',
      amount: -1200.00,
      currency: 'CHF',
      type: 'DBIT',
      counterparty: 'Google Ireland Limited',
      date: '2024-10-12'
    },
    expected: {
      account: '6600',
      vatRate: 8.1,
      minConfidence: 90
    }
  },
  {
    name: 'IT Services - Shopify',
    transaction: {
      description: 'Shopify Subscription October',
      amount: -89.00,
      currency: 'CHF',
      type: 'DBIT',
      counterparty: 'Shopify Inc',
      date: '2024-10-01'
    },
    expected: {
      account: '6700',
      vatRate: 8.1,
      minConfidence: 90
    }
  },
  {
    name: 'IT Services - Microsoft',
    transaction: {
      description: 'Microsoft 365 Business',
      amount: -45.00,
      currency: 'CHF',
      type: 'DBIT',
      counterparty: 'Microsoft Ireland Operations',
      date: '2024-10-01'
    },
    expected: {
      account: '6700',
      vatRate: 8.1,
      minConfidence: 85
    }
  },
  {
    name: 'Telecommunications',
    transaction: {
      description: 'Swisscom Mobile & Internet',
      amount: -125.00,
      currency: 'CHF',
      type: 'DBIT',
      counterparty: 'Swisscom AG',
      date: '2024-10-05'
    },
    expected: {
      account: '6510',
      vatRate: 8.1,
      minConfidence: 95
    }
  },
  {
    name: 'Private Expense - Netflix',
    transaction: {
      description: 'Netflix Subscription',
      amount: -19.90,
      currency: 'CHF',
      type: 'DBIT',
      counterparty: 'Netflix International BV',
      date: '2024-10-15'
    },
    expected: {
      account: '2260',
      vatRate: 0.0,
      minConfidence: 90
    }
  },
  {
    name: 'Unknown Merchant',
    transaction: {
      description: 'Payment to Unknown Supplier',
      amount: -250.00,
      currency: 'CHF',
      type: 'DBIT',
      counterparty: 'ABC Trading GmbH',
      date: '2024-10-15'
    },
    expected: {
      account: '6800',
      vatRate: 8.1,
      minConfidence: 50  // Should be low confidence for unknown
    }
  }
]

interface TestResult {
  name: string
  passed: boolean
  classification: any
  errors: string[]
  processingTime: number
}

async function runTests() {
  console.log('🧪 Starting Enhanced Classification System Tests\n')
  console.log('=' .repeat(80))

  const results: TestResult[] = []
  let totalTime = 0

  // Get a test project ID (you may need to adjust this)
  const { data: projects } = await supabase.from('projects').select('id').limit(1)
  const projectId = projects?.[0]?.id

  if (!projectId) {
    console.error('❌ No project found. Please create a project first.')
    return
  }

  console.log(`📋 Testing with Project ID: ${projectId}\n`)

  for (const test of TEST_TRANSACTIONS) {
    console.log(`\n🔍 Testing: ${test.name}`)
    console.log('-'.repeat(80))

    const startTime = Date.now()
    const errors: string[] = []

    try {
      // Call the unified classification orchestrator
      const { data, error } = await supabase.functions.invoke('unified-classification-orchestrator', {
        body: {
          transaction: test.transaction,
          projectId: projectId,
          mandateId: projectId, // Using project ID as mandate for testing
          userId: 'test-user'
        }
      })

      const processingTime = Date.now() - startTime
      totalTime += processingTime

      if (error) {
        errors.push(`API Error: ${error.message}`)
        console.log(`❌ FAILED: ${error.message}`)
      } else {
        const classification = data.classification

        console.log(`✓ Account: ${classification.accountNumber} - ${classification.accountName}`)
        console.log(`✓ Confidence: ${classification.confidence}%`)
        console.log(`✓ VAT Rate: ${classification.vatRate}%`)
        console.log(`✓ Source: ${classification.source}`)
        console.log(`✓ Processing Time: ${processingTime}ms`)
        console.log(`✓ Reasoning: ${classification.reasoning}`)

        // Validate against expected results
        let passed = true

        if (classification.accountNumber !== test.expected.account) {
          errors.push(`Account mismatch: expected ${test.expected.account}, got ${classification.accountNumber}`)
          passed = false
        }

        if (classification.vatRate !== test.expected.vatRate) {
          errors.push(`VAT rate mismatch: expected ${test.expected.vatRate}, got ${classification.vatRate}`)
          passed = false
        }

        if (classification.confidence < test.expected.minConfidence) {
          errors.push(`Confidence too low: expected >=${test.expected.minConfidence}%, got ${classification.confidence}%`)
          passed = false
        }

        if (processingTime > 1000) {
          errors.push(`Processing too slow: ${processingTime}ms (should be <1000ms)`)
          passed = false
        }

        if (passed) {
          console.log(`\n✅ PASSED`)
        } else {
          console.log(`\n❌ FAILED`)
          errors.forEach(err => console.log(`   - ${err}`))
        }

        results.push({
          name: test.name,
          passed,
          classification,
          errors,
          processingTime
        })
      }
    } catch (error) {
      console.log(`❌ FAILED: ${error.message}`)
      errors.push(`Exception: ${error.message}`)
      results.push({
        name: test.name,
        passed: false,
        classification: null,
        errors,
        processingTime: Date.now() - startTime
      })
    }
  }

  // Print summary
  console.log('\n\n' + '='.repeat(80))
  console.log('📊 TEST SUMMARY')
  console.log('='.repeat(80))

  const passed = results.filter(r => r.passed).length
  const failed = results.filter(r => !r.passed).length
  const avgTime = totalTime / results.length

  console.log(`\nTotal Tests: ${results.length}`)
  console.log(`✅ Passed: ${passed} (${((passed / results.length) * 100).toFixed(1)}%)`)
  console.log(`❌ Failed: ${failed} (${((failed / results.length) * 100).toFixed(1)}%)`)
  console.log(`⏱️  Average Processing Time: ${avgTime.toFixed(0)}ms`)
  console.log(`⏱️  Total Processing Time: ${totalTime}ms`)

  // Performance metrics
  console.log('\n📈 PERFORMANCE METRICS')
  console.log('-'.repeat(80))
  console.log(`Target: <100ms per transaction`)
  console.log(`Actual: ${avgTime.toFixed(0)}ms per transaction`)
  console.log(`Status: ${avgTime < 100 ? '✅ PASS' : '⚠️  NEEDS OPTIMIZATION'}`)

  // Accuracy metrics
  const accuracy = (passed / results.length) * 100
  console.log('\n🎯 ACCURACY METRICS')
  console.log('-'.repeat(80))
  console.log(`Target: 99% accuracy`)
  console.log(`Actual: ${accuracy.toFixed(1)}% accuracy`)
  console.log(`Status: ${accuracy >= 99 ? '✅ PASS' : accuracy >= 90 ? '⚠️  GOOD' : '❌ NEEDS IMPROVEMENT'}`)

  // Confidence distribution
  const confidences = results
    .filter(r => r.classification)
    .map(r => r.classification.confidence)
  
  const highConfidence = confidences.filter(c => c >= 90).length
  const mediumConfidence = confidences.filter(c => c >= 70 && c < 90).length
  const lowConfidence = confidences.filter(c => c < 70).length

  console.log('\n📊 CONFIDENCE DISTRIBUTION')
  console.log('-'.repeat(80))
  console.log(`High (90-100%): ${highConfidence} (${((highConfidence / confidences.length) * 100).toFixed(1)}%)`)
  console.log(`Medium (70-89%): ${mediumConfidence} (${((mediumConfidence / confidences.length) * 100).toFixed(1)}%)`)
  console.log(`Low (<70%): ${lowConfidence} (${((lowConfidence / confidences.length) * 100).toFixed(1)}%)`)

  // Failed tests detail
  if (failed > 0) {
    console.log('\n❌ FAILED TESTS DETAIL')
    console.log('-'.repeat(80))
    results.filter(r => !r.passed).forEach(result => {
      console.log(`\n${result.name}:`)
      result.errors.forEach(err => console.log(`  - ${err}`))
    })
  }

  console.log('\n' + '='.repeat(80))
  console.log('✨ Testing Complete!')
  console.log('='.repeat(80))
}

// Run the tests
runTests().catch(console.error)

